// Who holds a title right now.
//
// At most a few dozen rows exist per period (nine daily titles and one region
// owner per region), so the current holders are kept in memory and refreshed
// every 30 seconds. Every player reference (user cards, search hits, feed
// authors, leaderboard rows, the game snapshot) reads the chip beside a name
// from here without a query of its own, and the XP boost of a region owner
// reads the same list.
//
// `titleRefOf` is synchronous, for the mappers that build a player reference
// from a profile they already hold. The list it reads is kept fresh by the
// `titleHolders` middleware on every API request (awaited, one small indexed
// read at most every 30 seconds); code that runs outside a request (jobs,
// game events) awaits `currentHolders()` itself.
import type { TitleRef } from "@hype/contracts/titles-catalog";
import { titleDef, titlePriority } from "@hype/contracts/titles-catalog";
import { DailyTitleModel } from "@hype/db";
import { createMiddleware } from "hono/factory";

import { logEvent } from "../../lib/request-log";

import { utcDayKey, weekStartKey } from "./periods";

export const HOLDERS_TTL_MS = 30_000;

export interface TitleRow {
	awardedAt: Date;
	boostPct: number;
	day: string;
	endsAt: Date;
	period: "day" | "week";
	/** Set when staff took the title away: it rests until the period ends. */
	revokedAt: Date | null;
	rowId: string;
	startsAt: Date;
	steamId: string | null;
	titleId: string;
	/** Null when the title rests (nobody reached the minimum). */
	userId: string | null;
	value: number;
}

interface Snapshot {
	loadedAt: number;
	rows: TitleRow[];
}

let snapshot: Snapshot | null = null;
let loading: Promise<Snapshot> | null = null;

interface StoredRow {
	_id: unknown;
	awardedAt: Date;
	boostPct?: number;
	day: string;
	endsAt: Date;
	period: "day" | "week";
	revokedAt?: Date | null;
	startsAt: Date;
	steamId?: string | null;
	titleId: string;
	userId?: unknown;
	value?: number;
}

export const toTitleRow = (doc: StoredRow): TitleRow => ({
	awardedAt: doc.awardedAt,
	boostPct: doc.boostPct ?? 0,
	day: doc.day,
	endsAt: doc.endsAt,
	period: doc.period,
	revokedAt: doc.revokedAt ?? null,
	rowId: String(doc._id),
	startsAt: doc.startsAt,
	steamId: doc.steamId ?? null,
	titleId: doc.titleId,
	userId: doc.userId ? String(doc.userId) : null,
	value: doc.value ?? 0,
});

/** The stored rows of the running day and the running week (held, resting and revoked). */
async function loadRows(now: Date): Promise<TitleRow[]> {
	const today = utcDayKey(now);
	const monday = weekStartKey(now);
	// `session: undefined` on purpose: this read must never join the ambient
	// transaction of a game event (packages/db/src/lib/tx.ts). The list is
	// shared by every request, so it may not live or die with one event.
	const docs = await DailyTitleModel.find(
		{ day: { $in: [today, monday] } },
		null,
		{ session: undefined }
	).lean<StoredRow[]>();
	return docs
		.map(toTitleRow)
		.filter((row) => row.day === (row.period === "week" ? monday : today));
}

const liveRows = (rows: TitleRow[], now: Date): TitleRow[] =>
	rows.filter(
		(row) =>
			row.startsAt.getTime() <= now.getTime() &&
			row.endsAt.getTime() > now.getTime()
	);

/** The rows of the running periods, cached for 30 seconds. */
export async function currentRows(now: Date = new Date()): Promise<TitleRow[]> {
	const fresh =
		snapshot && Math.abs(now.getTime() - snapshot.loadedAt) < HOLDERS_TTL_MS;
	if (snapshot && fresh) {
		return liveRows(snapshot.rows, now);
	}
	if (!loading) {
		loading = loadRows(now)
			.then((rows) => {
				snapshot = { loadedAt: now.getTime(), rows };
				return snapshot;
			})
			.finally(() => {
				loading = null;
			});
	}
	return liveRows((await loading).rows, now);
}

const isHeld = (row: TitleRow): boolean =>
	row.userId !== null && row.revokedAt === null;

const byPriority = (a: TitleRow, b: TitleRow): number =>
	titlePriority(a.titleId) - titlePriority(b.titleId);

/** Titles held right now (not resting, not revoked), highest priority first. */
export async function currentHolders(
	now: Date = new Date()
): Promise<TitleRow[]> {
	return (await currentRows(now)).filter(isHeld).sort(byPriority);
}

/** Forget the cached list: after an award or a revoke, so it shows at once. */
export function clearTitleHolders(): void {
	snapshot = null;
}

function heldBy(userId: unknown, now: Date): TitleRow[] {
	if (!(snapshot && userId)) {
		return [];
	}
	const key = String(userId);
	return liveRows(snapshot.rows, now)
		.filter((row) => isHeld(row) && row.userId === key)
		.sort(byPriority);
}

const refOf = (rows: TitleRow[]): TitleRef | null => {
	const [first, ...rest] = rows.filter((row) => titleDef(row.titleId));
	if (!first) {
		return null;
	}
	const others = rest.flatMap((row) => titleDef(row.titleId)?.name ?? []);
	return others.length > 0
		? { id: first.titleId, others }
		: { id: first.titleId };
};

/**
 * The chip beside this player's name: their highest-priority title and the
 * names of the others. Synchronous, from the cached list (see the header).
 */
export function titleRefOf(
	userId: unknown,
	now: Date = new Date()
): TitleRef | null {
	return refOf(heldBy(userId, now));
}

/** The same for code that can wait: refreshes the list when it is stale. */
export async function loadTitleRef(
	userId: unknown,
	now: Date = new Date()
): Promise<TitleRef | null> {
	await currentRows(now);
	return titleRefOf(userId, now);
}

/** XP boost in percent this player has from a title they hold right now. */
export async function titleXpBoostPctOf(
	userId: unknown,
	now: Date = new Date()
): Promise<number> {
	const key = String(userId);
	const holders = await currentHolders(now);
	return holders
		.filter((row) => row.userId === key)
		.reduce((best, row) => Math.max(best, row.boostPct), 0);
}

/**
 * Keeps the cached list fresh for the request (so `titleRefOf` is right in
 * every mapper below it). A failed read never fails the request: names are
 * then shown without chips until the next request.
 */
export const titleHolders = createMiddleware(async (_c, next) => {
	try {
		await currentRows();
	} catch (error) {
		logEvent("warn", { action: "titles.holders_failed" }, error);
	}
	await next();
});
