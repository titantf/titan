// Past holders of the board titles as owners of the title's one item (#843).
// One-time, per title: a new serial whose item history is rebuilt from
// `daily_titles` (every award since the titles began), and today's holder's
// copy goes on under that serial. Run by scripts/backfill-title-history.ts.
//
// The copies from before keep their own pages: the log is append-only, so an
// old serial ends (via "title-history") and is not rewritten. The row keeps
// its id and what its holder did to it, so a worn title stays worn.
//
// Safe to run again: each title is one transaction that also writes its
// `data_migrations` marker, and a title with a marker is left alone. A title
// whose item is not yet with today's holder waits for a later run.
import { ALL_TITLES } from "@hype/contracts/titles-catalog";
import {
	DailyTitleModel,
	InventoryItemModel,
	ITEM_COPY_FIELDS,
	mongoose,
	TitleGrantModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import {
	endCopy,
	type InventoryRowLean,
	pickCopyData,
} from "../inventory/item-gateway";
import {
	unwrapFromParcel,
	type WrappedCopy,
} from "../inventory/item-gateway-parcel";
import {
	recordCreated,
	recordItemEvents,
	reserveSerials,
} from "../inventory/item-history";
import { setFavourite } from "../inventory/items";
import {
	BOARD_BACKFILL_SOURCE,
	boardHolders,
	boardTitleKey,
	migrationMarkers,
	OWN_SOURCES,
} from "./board-items";
import { findTitleDefinition } from "./grants";
import {
	AWARD_REF,
	type AwardRow,
	spanEvents,
	type TitleSpan,
	titleSpans,
} from "./history-spans";
import { GRANT_REF } from "./one-item";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;

/** `via` of the last entry of a copy whose title went on under the new serial. */
export const TITLE_HISTORY_VIA = "title-history";
/** Entries written at a time. */
const BATCH = 500;

/** The `data_migrations` marker of one title. */
export const titleHistoryMarker = (key: string): string =>
	`board-title-history:${key}`;

/* ---------------------------------- plan ---------------------------------- */

/**
 * `write`: ready. `done`: written before. `empty`: nobody ever held it.
 * `waiting`: the item is not with today's holder yet; run again later.
 * `failed`: the write threw (logged) and changed nothing.
 */
export type TitleHistoryStatus =
	"done" | "empty" | "failed" | "waiting" | "write";

/** Today's holder's copy and the grant it came with. */
interface HeldCopy {
	grantId: ObjectId;
	row: InventoryRowLean;
	userId: string;
}

interface TitleState {
	held: HeldCopy | null;
	itemId: ObjectId | null;
	/** Why it waits. */
	reason?: string;
	spans: TitleSpan[];
	status: TitleHistoryStatus;
}

interface BoardTitle {
	id: string;
	key: string;
}

const TITLES: readonly BoardTitle[] = ALL_TITLES.flatMap((def) => {
	const key = boardTitleKey(def.id);
	return key ? [{ id: def.id, key }] : [];
});

const plain = (status: TitleHistoryStatus, reason?: string): TitleState => ({
	held: null,
	itemId: null,
	...(reason ? { reason } : {}),
	spans: [],
	status,
});

/** The copy `holder` has, null when nobody should have one, or why to wait. */
async function heldCopy(
	key: string,
	holder: string | null,
	session: ClientSession | null
): Promise<HeldCopy | string | null> {
	const grants = await TitleGrantModel.find(
		{
			key,
			removedAt: { $type: "null" },
			source: { $in: [...OWN_SOURCES] },
		},
		{ serial: 1, userId: 1 }
	)
		.session(session)
		.lean<{ _id: ObjectId; serial?: number | null; userId: ObjectId }[]>();
	const [grant] = grants;
	if (!(grant || holder)) {
		return null;
	}
	if (!grant || grants.length > 1 || String(grant.userId) !== holder) {
		return "the item is not with today's holder yet";
	}
	const row = grant.serial
		? await InventoryItemModel.findOne({
				serial: grant.serial,
				userId: grant.userId,
			})
				.session(session)
				.lean<InventoryRowLean>()
		: null;
	return row
		? { grantId: grant._id, row, userId: String(grant.userId) }
		: "today's holder no longer has the item";
}

async function readTitle(
	title: BoardTitle,
	now: Date,
	session: ClientSession | null
): Promise<TitleState> {
	const marker = await migrationMarkers().findOne(
		{ _id: titleHistoryMarker(title.key) },
		{ projection: { _id: 1 }, ...(session ? { session } : {}) }
	);
	if (marker) {
		return plain("done");
	}
	const def = await findTitleDefinition(title.key, session ?? undefined);
	if (!def) {
		return plain("waiting", "the title has no item yet");
	}
	const holder = (await boardHolders(now, session)).get(title.key) ?? null;
	const rows = await DailyTitleModel.find(
		{ startsAt: { $lte: now }, titleId: title.id },
		{ endsAt: 1, revokedAt: 1, startsAt: 1, userId: 1 }
	)
		.sort({ startsAt: 1, awardedAt: 1 })
		.session(session)
		.lean<AwardRow[]>();
	const held = await heldCopy(title.key, holder, session);
	if (typeof held === "string") {
		return plain("waiting", held);
	}
	const spans = titleSpans(rows, holder, now);
	if (spans.length === 0) {
		return plain("empty");
	}
	return { held, itemId: def._id, spans, status: "write" };
}

/* ---------------------------------- write --------------------------------- */

/** Point the title's grants at the serial; a title without one gets its last. */
async function linkGrants(
	key: string,
	last: TitleSpan,
	serial: number,
	session: ClientSession
): Promise<void> {
	const linked = await TitleGrantModel.updateMany(
		{ key, source: { $in: [...OWN_SOURCES] } },
		{ $set: { serial } },
		{ session }
	);
	if (linked.matchedCount === 0) {
		// So the next holder gets this item (./one-item.ts finds it by grant).
		await TitleGrantModel.create(
			[
				{
					grantedAt: last.from,
					key,
					removedAt: last.to,
					serial,
					source: BOARD_BACKFILL_SOURCE,
					userId: new mongoose.Types.ObjectId(last.userId),
				},
			],
			{ session }
		);
	}
}

/** Take today's holder's copy off its old serial; the same row comes back below. */
async function endOldSerial(
	held: HeldCopy,
	session: ClientSession
): Promise<InventoryRowLean> {
	const row = await endCopy(
		{ _id: held.row._id, serial: held.row.serial, userId: held.row.userId },
		{
			event: "revoked",
			ref: { id: held.grantId, type: GRANT_REF },
			via: TITLE_HISTORY_VIA,
		},
		session
	);
	if (!row) {
		throw new Error("title history: the holder's copy could not be moved");
	}
	return row;
}

/** Write one title's history; returns the number of entries. */
async function writeHistory(
	key: string,
	state: TitleState,
	serial: number,
	session: ClientSession
): Promise<number> {
	const { held, itemId, spans } = state;
	const [first] = spans;
	const last = spans.at(-1);
	if (!(first && last && itemId)) {
		return 0;
	}
	const row = held ? await endOldSerial(held, session) : null;
	const copy = {
		_id: row?._id ?? new mongoose.Types.ObjectId(),
		itemId,
		serial,
	};
	await recordCreated(
		[{ ...copy, quantity: 1, userId: first.userId }],
		{ origin: "reward", ref: { id: first.awardId, type: AWARD_REF } },
		session,
		first.from
	);
	const events = spanEvents(spans, copy);
	for (let i = 0; i < events.length; i += BATCH) {
		// biome-ignore lint/performance/noAwaitInLoops: the entries of one serial are numbered in order
		await recordItemEvents(events.slice(i, i + BATCH), session);
	}
	if (held && row) {
		await unwrapFromParcel(
			[
				{
					...(pickCopyData(row, ITEM_COPY_FIELDS) as Partial<WrappedCopy>),
					inventoryItemId: copy._id,
					itemId,
					quantity: 1,
					serial,
				},
			],
			held.userId,
			{ steamId: row.steamId, userId: held.userId },
			{ id: held.grantId, type: GRANT_REF },
			session
		);
	}
	await linkGrants(key, last, serial, session);
	return 1 + events.length + (held ? 2 : 0);
}

/** Write one title and its marker in one transaction. */
async function writeTitle(
	title: BoardTitle,
	now: Date
): Promise<{ entries: number; state: TitleState }> {
	const [serial] = await reserveSerials(1);
	const written = await withTransaction(async (session) => {
		// Read again inside: the award may have moved the title since the plan.
		const state = await readTitle(title, now, session);
		if (!serial || state.status === "done" || state.status === "waiting") {
			return { entries: 0, state };
		}
		const entries =
			state.status === "write"
				? await writeHistory(title.key, state, serial, session)
				: 0;
		// Also for a title nobody held: from here on the moves write its history.
		await migrationMarkers().insertOne(
			{ _id: titleHistoryMarker(title.key), at: new Date(), changed: entries },
			{ session }
		);
		return { entries, state };
	});
	const row = written.entries > 0 ? written.state.held?.row : null;
	if (row?.favourite) {
		await setFavourite(
			{ steamId: String(row.steamId ?? ""), userId: row.userId },
			row._id,
			true
		);
	}
	return written;
}

/* ---------------------------------- report -------------------------------- */

export interface TitleHistoryLine {
	/** History entries written (0 in a plan). */
	entries: number;
	key: string;
	/** Different players who held it. */
	owners: number;
	reason?: string;
	/** Times it changed hands or came back, the first holder included. */
	spans: number;
	status: TitleHistoryStatus;
}

export interface TitleHistoryReport {
	counts: Record<TitleHistoryStatus, number>;
	entries: number;
	titles: TitleHistoryLine[];
}

const lineOf = (
	key: string,
	state: TitleState,
	entries: number
): TitleHistoryLine => ({
	entries,
	key,
	owners: new Set(state.spans.map((span) => span.userId)).size,
	...(state.reason ? { reason: state.reason } : {}),
	spans: state.spans.length,
	status: state.status,
});

async function runTitle(
	title: BoardTitle,
	apply: boolean,
	now: Date
): Promise<TitleHistoryLine> {
	const plan = await readTitle(title, now, null);
	if (!apply || plan.status === "done" || plan.status === "waiting") {
		return lineOf(title.key, plan, 0);
	}
	try {
		const { entries, state } = await writeTitle(title, now);
		return lineOf(title.key, state, entries);
	} catch (error) {
		logEvent(
			"warn",
			{ action: "titles.history_backfill_failed", key: title.key },
			error
		);
		return {
			...lineOf(title.key, plan, 0),
			reason: error instanceof Error ? error.message : String(error),
			status: "failed",
		};
	}
}

/**
 * Plan (`apply` false: reads only) or write the past holders of every board
 * title. In an apply, `write` counts the titles written now. Names no player.
 */
export async function backfillTitleHistory(
	apply: boolean,
	now: Date = new Date()
): Promise<TitleHistoryReport> {
	const report: TitleHistoryReport = {
		counts: { done: 0, empty: 0, failed: 0, waiting: 0, write: 0 },
		entries: 0,
		titles: [],
	};
	for (const title of TITLES) {
		// biome-ignore lint/performance/noAwaitInLoops: one title and one transaction at a time
		const line = await runTitle(title, apply, now);
		report.counts[line.status] += 1;
		report.entries += line.entries;
		report.titles.push(line);
	}
	return report;
}
