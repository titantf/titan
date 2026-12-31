// `player.settings.set` (per-key last-write-wins, ARCHITECTURE.md §9.3 item 9)
// and the foundation `settings` snapshot section.
import {
	FREE_MENTION_SOUNDS,
	freeMentionSound,
} from "@hype/contracts/mention-sounds";
import { PLAYER_SETTING_DEFAULTS } from "@hype/contracts/player-settings";
import { ProfileModel, UserModel } from "@hype/db";
import {
	GAME_SETTING_KEYS,
	type GameSettingKey,
	type GameSettings,
	GameSettingsSchema,
	playerSettingsSet,
} from "@hype/game-contract";

import { heldPrefixesOf, type PrefixPlayer } from "../../core/chat-prefixes";
import { getFlags } from "../../core/flags";
import type { SettingsViewer } from "../../core/player-setting-options";
import {
	chatPrefixOf,
	isFilledIn,
	mayPickChatPrefix,
	prefixNeeds,
} from "../../core/player-settings";
import { isPlus } from "../../core/settings";
import { defaultPresets, readPresets } from "../../inventory/presets/list";
import {
	registerEvent,
	registerRevWatch,
	registerSnapshotSection,
} from "./registry";
import type { ClientSession, ObjectId } from "./types";

/** Default of every key: the shared list, and the fields only the game has. */
const DEFAULTS = GameSettingsSchema.parse({
	...PLAYER_SETTING_DEFAULTS,
	chatPrefix: "",
	installed: false,
	levelTiers: PLAYER_SETTING_DEFAULTS.chatPrefix,
	ownWeapons: 0,
	petDye: 0,
	petName: "",
	petSkin: 0,
	petType: 0,
	roundEndMusicTold: false,
	sprayRulesSeen: false,
} satisfies GameSettings);

/** A free mention sound staff switched off for everyone (#2013). */
const isMentionSoundOff = (
	choice: unknown,
	flags: Readonly<Partial<Record<string, boolean>>>
): boolean =>
	typeof choice === "number" &&
	freeMentionSound(choice, flags) !== FREE_MENTION_SOUNDS[choice];

/**
 * Stored settings → section body (every key, defaults filled, schema-shaped).
 * The chat prefix is the player's newest choice, from the game or the website,
 * in both of its fields; `levelTiers` cannot say "None" (-1), `chatPrefix` can.
 * A mention sound staff switched off is sent as Titan's own (#2013).
 */
export function settingsBody(
	profile: { gameSettings?: unknown } | null,
	flags: Readonly<Partial<Record<string, boolean>>> = {}
): GameSettings {
	const stored = profile?.gameSettings as Record<string, unknown> | undefined;
	const out: Record<string, unknown> = {};
	for (const key of GAME_SETTING_KEYS) {
		const v = stored?.[key];
		const parsed = GameSettingsSchema.shape[key].safeParse(v);
		out[key] =
			parsed.success && !isFilledIn(profile, key) ? parsed.data : DEFAULTS[key];
	}
	const prefix = chatPrefixOf(profile);
	out.chatPrefix = String(prefix);
	out.levelTiers = prefix < 0 ? DEFAULTS.levelTiers : prefix;
	if (isMentionSoundOff(out.mentionSound, flags)) {
		out.mentionSound = DEFAULTS.mentionSound;
	}
	return out as GameSettings;
}

function stampOf(map: unknown, key: string): Date | null {
	if (map instanceof Map) {
		const v = map.get(key);
		return v instanceof Date ? v : null;
	}
	if (map && typeof map === "object") {
		const v = (map as Record<string, unknown>)[key];
		return v instanceof Date ? v : null;
	}
	return null;
}

const PREFIX_TEXT_RE = /^-?\d{1,2}$/;

/** The chat prefix a patch key holds (`chatPrefix` as text, `levelTiers` as a number), else null. */
export function prefixIn(key: string, value: unknown): number | null {
	if (key === "levelTiers" && typeof value === "number") {
		return value;
	}
	if (
		key === "chatPrefix" &&
		typeof value === "string" &&
		PREFIX_TEXT_RE.test(value)
	) {
		return Number(value);
	}
	return null;
}

/** Who picks the chat prefixes of a patch; what they hold is read only for a prefix that needs it (#814). */
async function prefixViewer(
	userId: ObjectId | null,
	profile: (PrefixPlayer & { plusUntil?: Date | null }) | null,
	prefixes: readonly number[],
	session: ClientSession
): Promise<SettingsViewer> {
	const user = await UserModel.findById(userId, { role: 1 }, { session }).lean<{
		role?: string;
	}>();
	return {
		...(profile && prefixes.some(prefixNeeds)
			? { held: await heldPrefixesOf(profile) }
			: {}),
		plus: isPlus(profile, user?.role),
		role: user?.role,
	};
}

/** Says whether the player may have a value: no deleted preset, no mention
 * sound that is switched off, no chat prefix they do not hold. */
async function valueRules(
	userId: ObjectId | null,
	profile: (PrefixPlayer & { plusUntil?: Date | null }) | null,
	entries: readonly [string, unknown][],
	session: ClientSession
): Promise<(key: string, value: unknown) => boolean> {
	const prefixes = entries
		.map(([key, value]) => prefixIn(key, value))
		.filter((value) => value !== null);
	const viewer =
		prefixes.length > 0
			? await prefixViewer(userId, profile, prefixes, session)
			: null;
	const { presets } =
		userId && entries.some(([key]) => key === "loadoutPreset")
			? await readPresets(userId, session)
			: defaultPresets();
	const flags = await getFlags();
	return (key, value) => {
		if (key === "loadoutPreset") {
			return presets.some(({ id }) => id === value);
		}
		if (key === "mentionSound") {
			return !isMentionSoundOff(value, flags);
		}
		const prefix = prefixIn(key, value);
		return !viewer || prefix === null || mayPickChatPrefix(prefix, viewer);
	};
}

export function registerSettings(): void {
	registerEvent(playerSettingsSet, async (ctx, payload, session) => {
		if (!ctx.userId) {
			ctx.reject("NOT_PRESENT");
		}
		const profile = await ProfileModel.findOne(
			{ userId: ctx.userId },
			{
				gameSettingsUpdatedAt: 1,
				plusUntil: 1,
				steamId: 1,
				userId: 1,
			},
			{ session }
		).lean<
			PrefixPlayer & {
				gameSettingsUpdatedAt?: unknown;
				plusUntil?: Date | null;
			}
		>();
		const entries = Object.entries(payload.patch);
		// A choice carried over from a game server's own storage counts from when
		// the player made it, so the newest one wins whichever server is first (#1494).
		const when =
			payload.at === undefined
				? ctx.occurredAt
				: new Date(Math.min(payload.at * 1000, ctx.occurredAt.getTime()));
		// A game server may only store what the player may pick, by the rules of the
		// website and the !settings menu (#729, #2024); the rest is ignored.
		const mayStore = await valueRules(ctx.userId, profile, entries, session);
		const applied: string[] = [];
		const ignored: string[] = [];
		const $set: Record<string, unknown> = {};
		for (const [key, value] of entries) {
			const stamp = stampOf(profile?.gameSettingsUpdatedAt, key);
			// A newer website (or game) write wins over a replayed older one.
			if (stamp && stamp.getTime() > when.getTime()) {
				ignored.push(key);
				continue;
			}
			if (!mayStore(key, value)) {
				ignored.push(key);
				continue;
			}
			$set[`gameSettings.${key as GameSettingKey}`] = value;
			$set[`gameSettingsUpdatedAt.${key}`] = when;
			applied.push(key);
		}
		if (applied.length > 0) {
			await ProfileModel.updateOne(
				{ userId: ctx.userId },
				{ $set },
				{ session }
			);
			ctx.touch(ctx.steamId as string, "settings");
		}
		return { applied: applied.sort(), ignored: ignored.sort() };
	});

	registerSnapshotSection("settings", {
		load: async ({ profile }) => settingsBody(profile, await getFlags()),
	});

	// A change on the website or in the launcher reaches a connected player too.
	registerRevWatch({
		collection: "profiles",
		fields: ["gameSettings"],
		keyOf: (doc) =>
			typeof doc.steamId === "string" ? { steamId: doc.steamId } : null,
		sections: ["settings"],
	});
}
