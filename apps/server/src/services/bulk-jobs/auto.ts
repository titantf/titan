// New chests and Pet Eggs that open by themselves (#2281). The inventory
// leaves a row per chest or egg (../inventory/auto-open.ts); a run of the
// `bulk-jobs` job turns the rows of a player into one job of the same kind a
// press makes, so the odds, the history, the retries and the restart after a
// crash are those of ./engine.ts. A row goes in the transaction that puts its
// chest on a job, so a chest is never on two jobs.
import { isAdult } from "@hype/contracts/age";
import { bulkDropName } from "@hype/contracts/bulk-drop-name";
import {
	AutoOpeningModel,
	BulkJobModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import {
	type AutoOpenedNotice,
	ECONOMY_WELCOME_BOOST_NOTICE,
} from "@hype/game-contract";

import { ageChecksOn } from "../../lib/age-checks";
import { logEvent } from "../../lib/request-log";
import { queuePlayerPush } from "../game/core/player-push";
import { AUTO_SETTINGS, type AutoKind } from "../inventory/auto-open";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { moreThanBest, openedItems, wholeName } from "./auto-opened";
import { ownerOfJob } from "./claims";
import type { BulkJobRow, ObjectId, Session } from "./types";

/** Players' rows one look takes on. */
const LOOK_AT = 50;
/** Rows of one player one look puts on a job; the rest go on the next. */
const TAKE = 5000;
/** A result nobody looked at yet takes new chests this long. */
const REOPEN_MS = 7 * 24 * 60 * 60 * 1000;

/** Why nothing opens by itself now. */
type Refusal = "age" | "key" | "off";

interface AutoState {
	/** When the player last changed the setting. */
	changedAt: Date | null;
	refusal: Refusal | null;
}

const WORDS = {
	chests: {
		age: "Your new chest stayed closed in your inventory. Answer the 18+ question with !chests or on titan.tf.",
		closed: "Your new chest did not open. It is in your inventory.",
		many: "chests opened by themselves",
		one: "Your chest opened by itself",
	},
	eggs: {
		age: "Your new Pet Egg did not hatch and is in your inventory. Answer the 18+ question on titan.tf.",
		closed: "Your new Pet Egg did not hatch. It is in your inventory.",
		many: "Pet Eggs hatched by themselves",
		one: "Your Pet Egg hatched by itself",
	},
} as const;
const KEY_WAITS =
	"Your new chest stayed closed in your inventory: a Golden Key waits for a chest you open yourself.";

async function refusalOf(
	userId: ObjectId,
	kind: AutoKind,
	row: { gameSettings?: Record<string, unknown>; goldenKeyAt?: Date } | null,
	session?: Session
): Promise<Refusal | null> {
	if (row?.gameSettings?.[AUTO_SETTINGS[kind]] !== true) {
		return "off";
	}
	if (ageChecksOn()) {
		const user = await UserModel.findById(
			userId,
			{ ageBracket: 1 },
			{ session }
		).lean<{ ageBracket?: unknown }>();
		if (!isAdult(user?.ageBracket)) {
			return "age";
		}
	}
	return kind === "chests" && row.goldenKeyAt ? "key" : null;
}

async function stateOf(
	userId: ObjectId,
	kind: AutoKind,
	session?: Session
): Promise<AutoState> {
	const setting = AUTO_SETTINGS[kind];
	const row = await ProfileModel.findOne(
		{ userId },
		{
			[`gameSettings.${setting}`]: 1,
			[`gameSettingsUpdatedAt.${setting}`]: 1,
			goldenKeyAt: 1,
		},
		{ session }
	).lean<{
		gameSettings?: Record<string, unknown>;
		gameSettingsUpdatedAt?: Record<string, Date | undefined>;
		goldenKeyAt?: Date;
	}>();
	return {
		changedAt: row?.gameSettingsUpdatedAt?.[setting] ?? null,
		refusal: await refusalOf(userId, kind, row, session),
	};
}

/** The notice, for a player who is on a server now. */
async function tell(
	userId: ObjectId,
	data: AutoOpenedNotice,
	session: Session
): Promise<void> {
	const owner = await ownerOfJob(userId);
	if (owner?.steamId) {
		await queuePlayerPush(
			{
				hot: [],
				// What opened is one line for the whole server (#7055), and goes in
				// the level-up panel that waits for it (#7029). `text` is private.
				notice: { data, kind: ECONOMY_WELCOME_BOOST_NOTICE },
				steamId: owner.steamId,
			},
			session
		);
	}
}

/** What the notice says when nothing opened. */
const stayedClosed = (kind: AutoKind, text: string): AutoOpenedNotice => ({
	opened: { count: 0, items: [], kind, more: 0 },
	text,
});

/** The chests and eggs of `ids` the player still has, without presents. */
async function stillThere(
	userId: ObjectId,
	ids: readonly ObjectId[],
	session: Session
): Promise<ObjectId[]> {
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids }, userId, ...NOT_WRAPPED },
		{ _id: 1 },
		{ session }
	).lean<{ _id: ObjectId }[]>();
	const have = new Set(rows.map((row) => String(row._id)));
	// Each once, also when the same chest left two rows.
	return ids.filter((id) => have.delete(String(id)));
}

/** Puts `ids` on the last result nobody looked at yet, else on a new job. */
async function putOnJob(
	userId: ObjectId,
	kind: AutoKind,
	{ autoAt, ids }: { autoAt: Date; ids: ObjectId[] },
	session: Session
): Promise<void> {
	const reopened = await BulkJobModel.findOneAndUpdate(
		{
			autoAt: { $ne: null },
			createdAt: { $gt: new Date(autoAt.getTime() - REOPEN_MS) },
			kind,
			seen: false,
			// A stopped one keeps what it did not open closed.
			status: "done",
			total: { $lt: TAKE },
			userId,
		},
		{
			$inc: { total: ids.length },
			$push: { "pick.ids": { $each: ids } },
			$set: {
				autoAt,
				finishedAt: null,
				nextAt: autoAt,
				status: "running",
				// A Stop during its last group was not for the ones that came later.
				stopping: false,
			},
			$unset: { expiresAt: 1 },
		},
		{ session, sort: { _id: -1 } }
	).lean();
	if (reopened) {
		return;
	}
	await BulkJobModel.create(
		[
			{
				autoAt,
				key: String(new mongoose.Types.ObjectId()),
				kind,
				pick: { ids },
				reel: false,
				total: ids.length,
				userId,
			},
		],
		{ session }
	);
}

/** One player's rows of one kind: on a job, or gone when they stay closed. */
async function takeRows(
	userId: ObjectId,
	kind: AutoKind,
	session: Session
): Promise<void> {
	const autoAt = new Date();
	if (
		await BulkJobModel.exists({ kind, status: "running", userId }).session(
			session
		)
	) {
		return; // one job of a kind at a time: the rows wait for its end
	}
	const rows = await AutoOpeningModel.find({ kind, userId }, null, { session })
		.sort({ _id: 1 })
		.limit(TAKE)
		.lean<{ _id: ObjectId; at: Date; inventoryId: ObjectId }[]>();
	if (rows.length === 0) {
		return;
	}
	await AutoOpeningModel.deleteMany(
		{ _id: { $in: rows.map((row) => row._id) } },
		{ session }
	);
	const { changedAt, refusal } = await stateOf(userId, kind, session);
	// Turned off and on again in between: those are chests they already had.
	const fresh = rows.filter((row) => !(changedAt && row.at < changedAt));
	const ids = await stillThere(
		userId,
		fresh.map((row) => row.inventoryId),
		session
	);
	if (refusal === "off" || ids.length === 0) {
		return;
	}
	if (refusal) {
		const text = refusal === "key" ? KEY_WAITS : WORDS[kind].age;
		await tell(userId, stayedClosed(kind, text), session);
		return;
	}
	await putOnJob(userId, kind, { autoAt, ids }, session);
}

/** Puts new chests and eggs on jobs. Never throws: the rows wait for a later look. */
export async function sweepArrivals(): Promise<void> {
	try {
		const waiting = await AutoOpeningModel.aggregate<{
			_id: { kind: AutoKind; userId: ObjectId };
		}>([
			{
				$group: {
					_id: { kind: "$kind", userId: "$userId" },
					at: { $min: "$at" },
				},
			},
			{ $sort: { at: 1 } },
			{ $limit: LOOK_AT },
		]);
		for (const { _id } of waiting) {
			// biome-ignore lint/performance/noAwaitInLoops: one short transaction per player, the longest waiting first
			await sweepOne(_id.userId, _id.kind);
		}
	} catch (error) {
		logEvent("error", { action: "bulk_jobs.auto_look_failed" }, error);
	}
}

async function sweepOne(userId: ObjectId, kind: AutoKind): Promise<void> {
	try {
		await withTransaction((session) => takeRows(userId, kind, session));
	} catch (error) {
		// The player pressed "open" in the same moment: after that job.
		if (!isDuplicateKeyError(error)) {
			logEvent("error", { action: "bulk_jobs.auto_failed", kind }, error);
		}
	}
}

/**
 * Whether a job may open its next group: always for one the player started;
 * one that runs by itself ends when its setting was turned off (also when it
 * is on again), or a Golden Key waits.
 */
export async function autoMayGoOn(job: BulkJobRow): Promise<boolean> {
	if (!job.autoAt) {
		return true;
	}
	const { changedAt, refusal } = await stateOf(
		job.userId,
		job.kind as AutoKind
	);
	return refusal === null && !(changedAt && changedAt > job.autoAt);
}

/** What the end of a job writes on top, when it ran by itself. */
export const autoEnd = (job: BulkJobRow) =>
	job.autoAt
		? {
				runBest: null,
				runFrom: null,
				told: job.done,
				// Nothing opened: there is no result to look at.
				...(job.done === 0 ? { seen: true } : {}),
			}
		: {};

/** One chat line for everything this run of the job opened, or that nothing did. */
export async function tellOpened(
	job: BulkJobRow,
	session: Session
): Promise<void> {
	const opened = job.done - (job.told ?? 0);
	if (!job.autoAt) {
		return;
	}
	const kind = job.kind as AutoKind;
	const words = WORDS[kind];
	if (opened < 1) {
		// Not about a chest that was opened or given away in between.
		const kept = await stillThere(job.userId, job.pick?.ids ?? [], session);
		if (kept.length > 0) {
			await tell(job.userId, stayedClosed(kind, words.closed), session);
		}
		return;
	}
	const name = job.runBest ? wholeName(bulkDropName(job.runBest)) : "";
	const from = job.runFrom ?? [];
	const best = opened === 1 ? `: ${name}.` : `. Best: ${name}.`;
	const what = opened === 1 ? words.one : `${opened} ${words.many}`;
	await tell(
		job.userId,
		{
			opened: {
				count: opened,
				items: openedItems(from),
				kind,
				more: moreThanBest(from),
			},
			text: `${what}${name ? best : "."}`,
		},
		session
	);
}
