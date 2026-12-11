// `player.settings.set` (per-key last-write-wins, ARCHITECTURE.md §9.3 item 9)
// and the foundation `settings` snapshot section.
import { ProfileModel } from "@hype/db";
import type { GameSettingKey, GameSettings } from "@hype/game-contract";
import {
	GAME_SETTING_KEYS,
	GameSettingsSchema,
	playerSettingsSet,
} from "@hype/game-contract";

import { registerEvent, registerSnapshotSection } from "./registry";

/** Default of every key (mirrors the Profile schema defaults). */
const DEFAULTS = GameSettingsSchema.parse({
	autoConvert: false,
	botChat: true,
	challengeNotifications: true,
	chatBubbles: true,
	chatPrefix: "",
	connectNotifications: true,
	dropGems: 1,
	dropLucky: 1,
	dropXp: 1,
	globalChat: true,
	helpMenu: true,
	hideChat: false,
	hideEffects: false,
	installed: false,
	itemNotifications: true,
	jobProgress: true,
	jobStats: true,
	levelHud: 1,
	levelHudAnimation: 1,
	levelHudPercent: false,
	levelTiers: 1,
	levelUpNotifications: 1,
	loadoutPreset: 0,
	logo: true,
	missionProgress: true,
	missionStats: true,
	missions: true,
	mute: false,
	pyroVision: false,
	questNotifications: true,
	radioVolume: 100,
	reanimators: 1,
	reloadConsumable: false,
	roundNotifications: true,
	shortChatPrefix: false,
	snow: true,
	spectators: 1,
	supplyFaucets: true,
	syncNotifications: true,
	tankNotifications: true,
	targetHud: true,
	targetHudColor: "",
	targetHudSpawn: true,
	thirdPerson: false,
	tips: true,
	unreadNotifications: true,
	volume: 100,
	waveNotifications: true,
} satisfies GameSettings);

/** Stored settings → section body (every key, defaults filled, schema-shaped). */
export function settingsBody(stored: Record<string, unknown> | undefined) {
	const out: Record<string, unknown> = {};
	for (const key of GAME_SETTING_KEYS) {
		const v = stored?.[key];
		const parsed = GameSettingsSchema.shape[key].safeParse(v);
		out[key] = parsed.success ? parsed.data : DEFAULTS[key];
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

export function registerSettings(): void {
	registerEvent(playerSettingsSet, async (ctx, payload, session) => {
		if (!ctx.userId) {
			ctx.reject("NOT_PRESENT");
		}
		const profile = await ProfileModel.findOne(
			{ userId: ctx.userId },
			{ gameSettingsUpdatedAt: 1 },
			{ session }
		).lean();
		const applied: string[] = [];
		const ignored: string[] = [];
		const $set: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(payload.patch)) {
			const stamp = stampOf(profile?.gameSettingsUpdatedAt, key);
			// A newer website (or game) write wins over a replayed older one.
			if (stamp && stamp.getTime() > ctx.occurredAt.getTime()) {
				ignored.push(key);
				continue;
			}
			$set[`gameSettings.${key as GameSettingKey}`] = value;
			$set[`gameSettingsUpdatedAt.${key}`] = ctx.occurredAt;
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
		load: ({ profile }) =>
			Promise.resolve(
				settingsBody(profile?.gameSettings as Record<string, unknown>)
			),
	});
}
