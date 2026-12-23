// Who holds each title right now (GET /api/titles/holders, #744): one row per
// title held at this moment, with its public holders and since when.
//
// Two stores hold titles:
//   - the earned titles the site hands out by key (title_grants, #945): a
//     season or leaderboard result, the legend titles and the other event
//     titles. One open grant per holder; several players can hold one.
//   - the titles of the day and the weekly region owners (daily_titles):
//     one holder per period, read from the 30 second holders list.
// Role, Titan+, donor, contributor and sponsor titles mark a status, not a
// result, so they are not listed.
//
// Order: earned titles first (season, leaderboard, event; the rarest first,
// then the newest), then the region owners and the titles of the day in
// catalogue order. Private profiles are counted but never named.
//
// Bounded: one aggregation over the open earned grants (indexed on key and
// removedAt) that keeps the newest holders of each key, one read of their
// store items and one read of the holders' profiles. The result is the same
// for every viewer and kept a minute, like the titles page.
import { titleText } from "@hype/contracts/player-titles";
import {
	TITLE_HOLDER_KINDS,
	TITLE_HOLDERS_PER_TITLE,
	type TitleHolderEntry,
	type TitleHolderKind,
	type TitleHolders,
	type TitleHoldersRow,
} from "@hype/contracts/title-holders";
import { titleKeyFamily, titleKeyLabel } from "@hype/contracts/title-keys";
import type { TitlePlayer } from "@hype/contracts/titles";
import {
	regionOfTitle,
	titleDef,
	titlePriority,
} from "@hype/contracts/titles-catalog";
import {
	cleanItemName,
	type mongoose,
	StoreItemModel,
	TitleGrantModel,
} from "@hype/db";

import { cached } from "../stats/cache";

import { titleItemColour } from "./equipped";
import { currentHolders } from "./holders";
import { utcDayKey, weekStartKey } from "./periods";
import { holderPlayers } from "./players";
import { RACE_TTL_MS, TITLES_CACHE } from "./race";

/** The key families listed: results and events, not statuses. */
const EARNED_FAMILIES = ["season", "leaderboard", "event"] as const;
type EarnedFamily = (typeof EARNED_FAMILIES)[number];
/**
 * The grants a title of the day or a region owner also writes (board-items.ts,
 * #945). Those titles are listed once, from daily_titles with their icon and
 * tone, so their grants are not read as earned titles too (#1167).
 */
const BOARD_GRANT_KEYS = [/^leaderboard\.daily\./, /^leaderboard\.region\./];
/** Earned titles read at most (newest first). */
const MAX_EARNED_TITLES = 60;
/** Holders read per earned title: room for private ones left out. */
const HOLDERS_READ = TITLE_HOLDERS_PER_TITLE * 2;

type ObjectId = mongoose.Types.ObjectId;

interface GrantGroup {
	_id: string;
	count: number;
	holders: { grantedAt: Date; userId: ObjectId }[];
	latest: Date;
}

interface TitleItem {
	_id: ObjectId;
	function?: string | null;
	name?: string | null;
	quality?: string | null;
	titleKey: string;
}

const isEarnedFamily = (family: string | null): family is EarnedFamily =>
	(EARNED_FAMILIES as readonly string[]).includes(family ?? "");

/** The open earned grants, grouped by key with their newest holders. */
function earnedGroups(): Promise<GrantGroup[]> {
	return TitleGrantModel.aggregate<GrantGroup>([
		{
			$match: {
				key: {
					$in: EARNED_FAMILIES.map((f) => new RegExp(`^${f}\\.`)),
					$nin: BOARD_GRANT_KEYS,
				},
				removedAt: { $type: "null" },
			},
		},
		{
			$group: {
				_id: "$key",
				count: { $sum: 1 },
				holders: {
					$topN: {
						n: HOLDERS_READ,
						output: { grantedAt: "$grantedAt", userId: "$userId" },
						sortBy: { grantedAt: -1 },
					},
				},
				latest: { $max: "$grantedAt" },
			},
		},
		{ $sort: { latest: -1 } },
		{ $limit: MAX_EARNED_TITLES },
	]);
}

async function titleItems(keys: string[]): Promise<Map<string, TitleItem>> {
	if (keys.length === 0) {
		return new Map();
	}
	// `$type` as in the partial unique index on titleKey, so it is used.
	const items = await StoreItemModel.find(
		{ titleKey: { $in: keys, $type: "string" } },
		{ function: 1, name: 1, quality: 1, titleKey: 1 }
	).lean<TitleItem[]>();
	return new Map(items.map((item) => [item.titleKey, item]));
}

const publicHolders = (
	entries: { since: Date; userId: string }[],
	players: Map<string, TitlePlayer | null>
): TitleHolderEntry[] =>
	entries.flatMap(({ since, userId }) => {
		const player = players.get(userId);
		return player ? [{ player, since: since.toISOString() }] : [];
	});

const KIND_ORDER = new Map<TitleHolderKind, number>(
	TITLE_HOLDER_KINDS.map((kind, i) => [kind, i])
);

/** Earned titles first, rarest then newest; catalogue titles by priority. */
export function compareHolderRows(
	a: TitleHoldersRow,
	b: TitleHoldersRow
): number {
	const kind = (KIND_ORDER.get(a.kind) ?? 0) - (KIND_ORDER.get(b.kind) ?? 0);
	if (kind !== 0) {
		return kind;
	}
	if (a.kind === "region" || a.kind === "daily") {
		return titlePriority(a.id) - titlePriority(b.id);
	}
	return (
		a.count - b.count ||
		b.since.localeCompare(a.since) ||
		a.id.localeCompare(b.id)
	);
}

async function loadHolders(now: Date): Promise<TitleHoldersRow[]> {
	const [groups, held] = await Promise.all([
		earnedGroups(),
		currentHolders(now),
	]);
	const catalogue = held.filter((row) => row.userId && titleDef(row.titleId));
	const earned = groups.flatMap((group) => {
		const family = titleKeyFamily(group._id);
		return isEarnedFamily(family) ? [{ family, group }] : [];
	});
	const [items, players] = await Promise.all([
		titleItems(earned.map(({ group }) => group._id)),
		holderPlayers([
			...catalogue,
			...earned.flatMap(({ group }) =>
				group.holders.map((h) => ({ userId: String(h.userId) }))
			),
		]),
	]);
	const earnedRows = earned.map(({ family, group }): TitleHoldersRow => {
		const item = items.get(group._id);
		const label = titleKeyLabel(group._id) ?? group._id;
		return {
			color: item ? titleItemColour(item) : null,
			count: group.count,
			holders: publicHolders(
				group.holders.map((h) => ({
					since: h.grantedAt,
					userId: String(h.userId),
				})),
				players
			).slice(0, TITLE_HOLDERS_PER_TITLE),
			icon: null,
			id: group._id,
			itemId: item ? String(item._id) : null,
			kind: family,
			name: (item && titleText(cleanItemName(item.name ?? ""))) || label,
			since: group.latest.toISOString(),
			tone: null,
			until: null,
		};
	});
	const catalogueRows = catalogue.flatMap((row): TitleHoldersRow[] => {
		const def = titleDef(row.titleId);
		if (!(def && row.userId)) {
			return [];
		}
		return [
			{
				color: null,
				count: 1,
				holders: publicHolders(
					[{ since: row.startsAt, userId: row.userId }],
					players
				),
				icon: def.icon,
				id: def.id,
				itemId: null,
				kind: regionOfTitle(def.id) ? "region" : "daily",
				name: def.label,
				since: row.startsAt.toISOString(),
				tone: def.tone,
				until: row.endsAt.toISOString(),
			},
		];
	});
	return [...earnedRows, ...catalogueRows].sort(compareHolderRows);
}

/**
 * The first `limit` titles held right now, each with at most `perTitle`
 * named holders.
 */
export async function titleHolders(
	limit: number,
	perTitle: number,
	now: Date = new Date()
): Promise<TitleHolders> {
	const rows = await cached(
		`${TITLES_CACHE}holders:${utcDayKey(now)}:${weekStartKey(now)}`,
		RACE_TTL_MS,
		() => loadHolders(now)
	);
	return {
		rows: rows
			.slice(0, limit)
			.map((row) => ({ ...row, holders: row.holders.slice(0, perTitle) })),
		total: rows.length,
	};
}
