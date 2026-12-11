// players.name, players.discordInvited, players.contentInstalled.
import { GamePlayerSocialModel, ProfileModel } from "@hype/db";
import {
	playersContentInstalled,
	playersDiscordInvited,
	playersName,
} from "@hype/game-contract";

import { registerEvent } from "../core/registry";
import { ensureSocial } from "./util";

/** Keys set by `players.contentInstalled` (legacy `UPDATE user SET mute = 0, installed = 1`). */
const CONTENT_KEYS = { installed: true, mute: false } as const;

const stampOf = (
	map: Map<string, Date> | Record<string, Date> | undefined | null,
	key: string
): Date | null => {
	if (!map) {
		return null;
	}
	const v = map instanceof Map ? map.get(key) : map[key];
	return v ? new Date(v) : null;
};

export function registerPlayers(): void {
	// Name-change sync (legacy titan/event.sp:1204, row 174). Last write wins by
	// occurredAt, so an outage replay never overwrites a newer name.
	registerEvent(playersName, async (ctx, payload, session) => {
		const steamId = ctx.steamId as string;
		const social = await GamePlayerSocialModel.findOne(
			{ steamId },
			{ nameUpdatedAt: 1 },
			{ session }
		).lean<{ nameUpdatedAt?: Date | null }>();
		if (
			social?.nameUpdatedAt &&
			social.nameUpdatedAt.getTime() > ctx.occurredAt.getTime()
		) {
			return { applied: false };
		}
		await ProfileModel.updateOne(
			{ userId: ctx.userId },
			{ $set: { name: payload.name } },
			{ session }
		);
		await GamePlayerSocialModel.updateOne(
			{ steamId },
			{
				$set: { nameUpdatedAt: ctx.occurredAt },
				$setOnInsert: { steamId, userId: ctx.userId },
			},
			{ session, upsert: true }
		);
		ctx.touch(steamId, "profile");
		return { applied: true };
	});

	// Discord invite shown once (legacy query.sp:175, row 107).
	registerEvent(playersDiscordInvited, async (ctx, _payload, session) => {
		const steamId = ctx.steamId as string;
		await ensureSocial(steamId, ctx.userId, session);
		const res = await GamePlayerSocialModel.updateOne(
			{ discordInvitedAt: null, steamId },
			{ $set: { discordInvitedAt: ctx.occurredAt } },
			{ session }
		);
		const first = res.modifiedCount === 1;
		if (first) {
			ctx.touch(steamId, "social");
		}
		return { first };
	});

	// Content distributor (legacy content.sp:50, row 281).
	registerEvent(playersContentInstalled, async (ctx, _payload, session) => {
		const steamId = ctx.steamId as string;
		const profile = await ProfileModel.findOne(
			{ userId: ctx.userId },
			{ gameSettingsUpdatedAt: 1 },
			{ session }
		).lean();
		const $set: Record<string, unknown> = {};
		const applied: string[] = [];
		for (const [key, value] of Object.entries(CONTENT_KEYS)) {
			const stamp = stampOf(profile?.gameSettingsUpdatedAt, key);
			if (stamp && stamp.getTime() > ctx.occurredAt.getTime()) {
				continue;
			}
			$set[`gameSettings.${key}`] = value;
			$set[`gameSettingsUpdatedAt.${key}`] = ctx.occurredAt;
			applied.push(key);
		}
		if (applied.length > 0) {
			await ProfileModel.updateOne(
				{ userId: ctx.userId },
				{ $set },
				{ session }
			);
			ctx.touch(steamId, "settings");
		}
		await ensureSocial(steamId, ctx.userId, session);
		await GamePlayerSocialModel.updateOne(
			{ contentInstalledAt: null, steamId },
			{ $set: { contentInstalledAt: ctx.occurredAt } },
			{ session }
		);
		ctx.touch(steamId, "social");
		return { applied: applied.sort() };
	});
}
