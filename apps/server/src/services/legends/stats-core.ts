// The Legends stats reads' shared parts (#870): a legend by slot, the
// in-memory memo, a legend's ranked board, and the player and server views
// used by stats-read.ts (board, legend stats, ledger, CSV) and
// stats-player.ts (a player's stats). A private profile shows as "A private
// player" to everybody but its owner and moderators.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { PRIVATE_PLAYER_NAME } from "@hype/contracts/item-history";
import {
	type LegendBoardRow,
	type LegendStatsPlayer,
	legendShare,
} from "@hype/contracts/legends-stats";
import {
	GameServerModel,
	LegendBossModel,
	LegendLedgerModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";

import {
	type HistoryViewer,
	isHistoryStaff,
	PRIVACY_FIELDS,
	type PrivacySettings,
} from "../inventory/history-players";
import { latestHunt } from "./roster";
import {
	type LegendBoardEntry,
	type RankedEntry,
	rankBoard,
	serverLabel,
} from "./stats-board";

export type Id = mongoose.Types.ObjectId;

/**
 * Stages built from shared expression constants lose their literal types
 * (`-1` widens to number), so they are cast like economy-snapshot.ts does.
 */
export const pipeline = (stages: unknown[]) =>
	stages as mongoose.PipelineStage[];

/* ---------------------------------- legends --------------------------------- */

export interface StatsBoss {
	_id: Id;
	beatenAt: Date | null;
	finalBlow?: { steamId?: string | null } | null;
	maxHealth: number;
	name: string;
	season: number;
	slot: number;
}

export const BOSS_FIELDS = {
	beatenAt: 1,
	finalBlow: 1,
	maxHealth: 1,
	name: 1,
	season: 1,
	slot: 1,
} as const;

/** The legend in `slot` of `season` (the latest hunt's by default), or null. */
export async function legendFor(
	slot: number,
	season?: number
): Promise<StatsBoss | null> {
	const s = season ?? (await latestHunt())?.season;
	if (!s) {
		return null;
	}
	return await LegendBossModel.findOne(
		{ season: s, slot },
		BOSS_FIELDS
	).lean<StatsBoss>();
}

export const refOf = (boss: StatsBoss) => ({
	beaten: Boolean(boss.beatenAt),
	name: boss.name,
	season: boss.season,
	slot: boss.slot,
});

/* ----------------------------------- memo ----------------------------------- */

const MEMO_MAX = 200;
const memo = new Map<string, { expires: number; value: Promise<unknown> }>();

/** Keep a read for `ttlMs` in this process (concurrent callers share it). */
export function remember<T>(
	key: string,
	ttlMs: number,
	load: () => Promise<T>
): Promise<T> {
	const now = Date.now();
	const hit = memo.get(key);
	if (hit && hit.expires > now) {
		return hit.value as Promise<T>;
	}
	if (memo.size >= MEMO_MAX) {
		for (const [k, v] of memo) {
			if (v.expires <= now) {
				memo.delete(k);
			}
		}
		if (memo.size >= MEMO_MAX) {
			memo.clear();
		}
	}
	const value = load();
	memo.set(key, { expires: now + ttlMs, value });
	value.catch(() => {
		if (memo.get(key)?.value === value) {
			memo.delete(key);
		}
	});
	return value;
}

/** A beaten legend's ledger no longer changes. */
export const ttlOf = (boss: StatsBoss): number =>
	boss.beatenAt ? 10 * 60_000 : 30_000;

/* ----------------------------------- board ---------------------------------- */

// `$gt: null` holds only for a string (null and a missing field sort first).
export const IS_PLAYER = { $gt: ["$steamId", null] };
const unitsOf = (kind: string) => ({
	$sum: { $cond: [{ $eq: ["$kind", kind] }, "$units", 0] },
});
export const TALLY = {
	assists: unitsOf("assist"),
	events: { $sum: "$events" },
	firstAt: { $min: "$minute" },
	kills: unitsOf("kill"),
	lastAt: { $max: "$minute" },
	legendKills: unitsOf("legendKill"),
	ubers: unitsOf("uber"),
} as const;

export type Tally = Omit<LegendBoardEntry, "steamId">;

async function loadBoard(bossId: Id): Promise<LegendBoardEntry[]> {
	const rows = await LegendLedgerModel.aggregate<Tally & { _id: string }>(
		pipeline([
			{ $match: { bossId, steamId: { $ne: null } } },
			{ $group: { _id: "$steamId", damage: { $sum: "$amount" }, ...TALLY } },
		])
	).allowDiskUse(true);
	return rows.map(({ _id, ...r }) => ({ ...r, steamId: _id }));
}

/** A legend's board ranked by damage (kept in memory, see the header). */
export function rankedBoardOf(boss: StatsBoss): Promise<RankedEntry[]> {
	return remember(`board:${String(boss._id)}`, ttlOf(boss), async () =>
		rankBoard(await loadBoard(boss._id))
	);
}

export const damageOf = (ranked: readonly RankedEntry[]): number =>
	ranked.reduce((s, e) => s + e.damage, 0);

/* ---------------------------------- players --------------------------------- */

export interface ProfileLean {
	avatar?: string;
	name?: string;
	settings?: PrivacySettings | null;
	steamId: string;
	userId?: Id;
}

export async function profilesOf(
	steamIds: Iterable<string | null | undefined>
): Promise<Map<string, ProfileLean>> {
	const ids = [...new Set([...steamIds].filter((s): s is string => !!s))];
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await ProfileModel.find(
		{ steamId: { $in: ids } },
		{ avatar: 1, name: 1, steamId: 1, userId: 1, ...PRIVACY_FIELDS }
	).lean<ProfileLean[]>();
	return new Map(rows.map((p) => [p.steamId, p]));
}

/** The player themselves and moderators see what the player hides. */
export const seesHidden = (
	profile: Pick<ProfileLean, "userId"> | undefined,
	viewer: HistoryViewer | null
) =>
	isHistoryStaff(viewer) ||
	Boolean(profile?.userId && String(profile.userId) === viewer?.id);

export const hidesProfile = (
	profile: ProfileLean | undefined,
	viewer: HistoryViewer | null
) => Boolean(profile?.settings?.privateProfile) && !seesHidden(profile, viewer);

export function playerView(
	steamId: string,
	profile: ProfileLean | undefined,
	viewer: HistoryViewer | null = null
): LegendStatsPlayer {
	if (hidesProfile(profile, viewer)) {
		return { avatar: "", name: PRIVATE_PLAYER_NAME, steamId: null };
	}
	return {
		avatar: profile?.avatar ?? "",
		name: plainPlayerName(profile?.name) || steamId,
		steamId,
	};
}

export const int = (n: number | null | undefined) => Math.floor(n ?? 0);

export function boardRowView(
	e: RankedEntry,
	total: number,
	profile: ProfileLean | undefined
): LegendBoardRow {
	return {
		assists: int(e.assists),
		damage: int(e.damage),
		events: int(e.events),
		firstAt: e.firstAt.toISOString(),
		kills: int(e.kills),
		lastAt: e.lastAt.toISOString(),
		legendKills: int(e.legendKills),
		player: playerView(e.steamId, profile),
		rank: e.rank,
		share: legendShare(e.damage, total),
		ubers: int(e.ubers),
	};
}

/* ---------------------------------- servers --------------------------------- */

export interface ServerLean {
	_id: Id;
	alias?: string;
	countryId?: string;
	legacyId?: unknown;
	region?: string;
}

export async function serversOf(
	ids: Iterable<unknown>
): Promise<Map<string, ServerLean>> {
	const unique = new Map<string, Id>();
	for (const id of ids) {
		if (id) {
			unique.set(String(id), id as Id);
		}
	}
	if (unique.size === 0) {
		return new Map();
	}
	const rows = await GameServerModel.find(
		{ _id: { $in: [...unique.values()] } },
		{ alias: 1, countryId: 1, legacyId: 1, region: 1 }
	).lean<ServerLean[]>();
	return new Map(rows.map((s) => [String(s._id), s]));
}

export const serverRef = (id: string, servers: Map<string, ServerLean>) => {
	const server = servers.get(id);
	return { id, label: serverLabel(server), region: server?.region || null };
};

/** Two decimals, for ledger amounts and credits. */
export const cents = (n: number) => Math.round(n * 100) / 100;
