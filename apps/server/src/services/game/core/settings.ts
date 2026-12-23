// `player.settings.set` (per-key last-write-wins, ARCHITECTURE.md §9.3 item 9)
// and the foundation `settings` snapshot section.
import { PLAYER_SETTING_DEFAULTS } from "@hype/contracts/player-settings";
import { ProfileModel, UserModel } from "@hype/db";
import {
	GAME_SETTING_KEYS,
	type GameSettingKey,
	type GameSettings,
	GameSettingsSchema,
	playerSettingsSet,
} from "@hype/game-contract";

import {
	chatPrefixOf,
	isFilledIn,
	mayPickChatPrefix,
	type SettingsViewer,
} from "../../core/player-settings";
import { isPlus } from "../../core/settings";
import {
	registerEvent,
	registerRevWatch,
	registerSnapshotSection,
} from "./registry";

/** Default of every key: the shared list, and the fields only the game has. */
const DEFAULTS = GameSettingsSchema.parse({
	...PLAYER_SETTING_DEFAULTS,
	chatPrefix: "",
	installed: false,
	levelTiers: PLAYER_SETTING_DEFAULTS.chatPrefix,
	petDye: 0,
	petName: "",
	petSkin: 0,
	petType: 0,
	sprayRulesSeen: false,
} satisfies GameSettings);

/**
 * Stored settings → section body (every key, defaults filled, schema-shaped).
 * The chat prefix is the player's newest choice, from the game or the website,
 * in both of its fields; `levelTiers` cannot say "None" (-1), `chatPrefix` can.
 */
export function settingsBody(
	profile: { gameSettings?: unknown } | null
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

export function registerSettings(): void {
	registerEvent(playerSettingsSet, async (ctx, payload, session) => {
		if (!ctx.userId) {
			ctx.reject("NOT_PRESENT");
		}
		const profile = await ProfileModel.findOne(
			{ userId: ctx.userId },
			{ gameSettingsUpdatedAt: 1, plusUntil: 1 },
			{ session }
		).lean<{ gameSettingsUpdatedAt?: unknown; plusUntil?: Date | null }>();
		const entries = Object.entries(payload.patch);
		// A choice carried over from a game server's own storage counts from when
		// the player made it, so the newest one wins whichever server is first (#1494).
		const when =
			payload.at === undefined
				? ctx.occurredAt
				: new Date(Math.min(payload.at * 1000, ctx.occurredAt.getTime()));
		// A game server may only store a chat prefix the player may pick, by the
		// rule of the website and the !settings menu (#729); others are ignored.
		let viewer: SettingsViewer | null = null;
		if (entries.some(([key, value]) => prefixIn(key, value) !== null)) {
			const user = await UserModel.findById(
				ctx.userId,
				{ role: 1 },
				{ session }
			).lean<{ role?: string }>();
			viewer = { plus: isPlus(profile, user?.role), role: user?.role };
		}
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
			const prefix = prefixIn(key, value);
			if (viewer && prefix !== null && !mayPickChatPrefix(prefix, viewer)) {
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
		load: ({ profile }) => Promise.resolve(settingsBody(profile)),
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
