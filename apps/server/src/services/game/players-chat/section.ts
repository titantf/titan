// The public `social` snapshot section (ARCHITECTURE.md §12) and the rank
// computation behind `social.rank` and `GET /players/:id/rank`
// (legacy titan/progression/command.sp:68-173, rows 199–202).
import {
	GamePlayerSocialModel,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import type { SocialSection } from "@hype/game-contract";

import { chatPrefixTexts } from "../../core/chat-prefixes";
import {
	countryCode,
	countryName,
	countryStoredValues,
} from "../../stats/countries";
import { countryKey, placeIn, rankTable } from "../../stats/rank-table";
import {
	registerRevWatch,
	registerSnapshotSection,
	type SectionLoadCtx,
} from "../core/registry";
import { countGuildInvites } from "./guild-invites";
import { secondsSince, weeklyClaims } from "./playtime";
import { hoursOf } from "./util";

/** `social.rank` is cached this long (§12). */
export const RANK_CACHE_MS = 10 * 60_000;

export interface Rank {
	country: string;
	global: number;
	globalTotal: number;
	national: number;
	nationalTotal: number;
}

/** Profile.country values that mean the same country (legacy names and ISO2 codes). */
export function countryAliases(country: string): string[] {
	return countryStoredValues(country);
}

/**
 * Legacy rank: `COUNT(*) WHERE score >= mine` (ties rank together, and the
 * player counts themself), national rank the same within the same country. A
 * large site answers from the shared table (stats/rank-table), no counting.
 */
export async function computeRank(steamId: string): Promise<Rank> {
	const me = await ProfileModel.findOne(
		{ steamId },
		{ country: 1, score: 1 }
	).lean<{ country?: string; score?: number }>();
	const score = me?.score ?? 0;
	const table = await rankTable();
	if (table && me) {
		const code = countryCode(me.country);
		const key = countryKey(me.country);
		const everyone = placeIn(table.everyone, score);
		const own = key ? placeIn(table.countries.get(key), score) : null;
		return {
			country: code ? countryName(code) : (me.country ?? ""),
			global: everyone.rank,
			globalTotal: everyone.total,
			national: own?.rank ?? 0,
			nationalTotal: own?.total ?? 0,
		};
	}
	const aliases = countryAliases(me?.country ?? "");
	const [global, globalTotal, national, nationalTotal] = await Promise.all([
		me ? ProfileModel.countDocuments({ score: { $gte: score } }) : 0,
		ProfileModel.estimatedDocumentCount(),
		aliases.length > 0
			? ProfileModel.countDocuments({
					country: { $in: aliases },
					score: { $gte: score },
				})
			: 0,
		aliases.length > 0
			? ProfileModel.countDocuments({ country: { $in: aliases } })
			: 0,
	]);
	const code = countryCode(me?.country ?? "");
	return {
		country: code ? countryName(code) : (me?.country ?? ""),
		global,
		globalTotal,
		national,
		nationalTotal,
	};
}

/** Rank from the 10 min cache; recomputed (and stored) when stale. */
export async function cachedRank(
	steamId: string,
	now = new Date()
): Promise<Rank> {
	const social = await GamePlayerSocialModel.findOne(
		{ steamId },
		{ rank: 1 }
	).lean<{ rank?: Rank & { computedAt?: Date | null } }>();
	const cached = social?.rank;
	if (
		cached?.computedAt &&
		now.getTime() - cached.computedAt.getTime() < RANK_CACHE_MS
	) {
		return {
			country: cached.country,
			global: cached.global,
			globalTotal: cached.globalTotal,
			national: cached.national,
			nationalTotal: cached.nationalTotal,
		};
	}
	return await refreshRank(steamId, now);
}

export async function refreshRank(
	steamId: string,
	now = new Date()
): Promise<Rank> {
	const rank = await computeRank(steamId);
	await GamePlayerSocialModel.updateOne(
		{ steamId },
		{ $set: { rank: { ...rank, computedAt: now } } },
		{ upsert: true }
	);
	return rank;
}

export async function loadSocial(ctx: SectionLoadCtx): Promise<SocialSection> {
	const now = new Date();
	const [social, unread, weekSeconds, rank, prefixes, guildInvites] =
		await Promise.all([
			GamePlayerSocialModel.findOne({ steamId: ctx.steamId }).lean<{
				contentInstalledAt?: Date | null;
				creator?: { twitch?: string; youtube?: string };
				discordInvitedAt?: Date | null;
			}>(),
			ctx.userId
				? NotificationModel.countDocuments({
						recipientId: ctx.userId,
						viewed: false,
					})
				: 0,
			secondsSince(ctx.steamId, now, 7),
			cachedRank(ctx.steamId, now),
			chatPrefixTexts({
				steamId: ctx.steamId,
				userId: ctx.userId,
			}),
			ctx.userId ? countGuildInvites(ctx.userId, now) : 0,
		]);
	const profile = ctx.profile as
		| (typeof ctx.profile & {
				gameSettings?: { installed?: boolean };
				weekly?: Record<string, unknown>;
		  })
		| null;
	return {
		contentInstalled:
			Boolean(profile?.gameSettings?.installed) ||
			Boolean(social?.contentInstalledAt),
		creator: {
			twitch: social?.creator?.twitch ?? "",
			youtube: social?.creator?.youtube ?? "",
		},
		discordInvited: Boolean(social?.discordInvitedAt),
		guildInvites,
		prefixes,
		rank,
		unreadNotifications: unread,
		weeklyHours: hoursOf(weekSeconds),
		weeklyRewards: weeklyClaims(profile?.weekly, now),
	};
}

const idOf = (v: unknown): string | undefined =>
	v === null || v === undefined ? undefined : String(v);

export function registerSocialSection(): void {
	registerSnapshotSection("social", { load: loadSocial });
	// A website notification (new, read or viewed) reaches the game within ~1 s.
	registerRevWatch({
		collection: "notifications",
		fields: ["viewed", "read"],
		keyOf: (doc) => {
			const userId = idOf(doc.recipientId);
			return userId ? { userId } : null;
		},
		sections: ["social"],
	});
	// A player who joins or leaves a guild gains or loses its tag as a chat
	// prefix (#814). Leaving deletes the row, so it needs the one from before.
	registerRevWatch({
		beforeImage: true,
		collection: "guild_members",
		fields: ["guildId"],
		keyOf: (doc) => {
			const userId = idOf(doc.userId);
			return userId ? { userId } : null;
		},
		sections: ["social"],
	});
	// Season badges come at a season's end; a title is given or taken back at
	// any time, by staff, a role or a result (#814). Neither row is ever deleted.
	for (const collection of ["season_badges", "title_grants"]) {
		registerRevWatch({
			collection,
			keyOf: (doc) => {
				const userId = idOf(doc.userId);
				return userId ? { userId } : null;
			},
			sections: ["social"],
		});
	}
	// A guild invite sent, answered, withdrawn or lapsed (TTL delete) reaches the
	// game within ~1 s (#718). Deletes need the row from before.
	registerRevWatch({
		beforeImage: true,
		collection: "guild_pending",
		keyOf: (doc) => {
			const userId = idOf(doc.userId);
			return userId ? { userId } : null;
		},
		sections: ["social"],
	});
	// Weekly reward flags reset by the `reset-weekly-rewards` job; a rebirth.
	registerRevWatch({
		collection: "profiles",
		fields: ["rebirth", "weekly"],
		keyOf: (doc) => {
			const steamId = idOf(doc.steamId);
			return steamId ? { steamId } : null;
		},
		sections: ["social"],
	});
	// Creator lookups and flags written outside the event transaction.
	registerRevWatch({
		collection: "game_player_social",
		fields: ["creator", "discordInvitedAt", "contentInstalledAt"],
		keyOf: (doc) => {
			const steamId = idOf(doc.steamId);
			return steamId ? { steamId } : null;
		},
		sections: ["social"],
	});
}
