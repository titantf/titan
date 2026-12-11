// Arming: keep a delayed job row per record that will become due. An arm
// rule names a collection, the jobs its records wake and how to read their
// due times; the job stream route below applies it to every insert, delete
// and relevant update of that collection (whatever code path wrote it), and
// a fresh start re-arms every record that is still open. The run itself is
// the job's existing sweep: the row only decides WHEN it runs.
import { mongoose } from "@hype/db";
import { log } from "evlog";

import type { ChangeEvent } from "../../lib/change-stream";
import type { QueueEntry, QueueKey } from "../queue/store";
import { cancelJobs, scheduleJobs } from "../queue/store";
import type { Job } from "../types";
import type { StreamRoute } from "./watcher";

/** A record as an arm rule reads it (its projection). */
export type ArmDoc = Record<string, unknown> & { _id: unknown };

/** Due time per job of the rule (same order as `jobs`); null: nothing due (cancel). */
export type DueTimes = (Date | null)[];

export interface ArmRule {
	/** Collection of the records (from its model). */
	collection: string;
	/** Due times of a batch of records (async: some rules read a second collection). */
	due: (docs: ArmDoc[], now: Date) => Promise<DueTimes[]>;
	/** Updates that touch none of these fields cannot move a due time. */
	fields: readonly string[];
	/** Jobs the records wake (one delayed row per job and record). */
	jobs: readonly Job[];
	/** Records that may still become due (re-armed on a fresh start). */
	open: (now: Date) => Record<string, unknown>;
	/** Fields `due` reads. */
	projection: Record<string, 1>;
}

/** A row runs this long after the due time, so `$lt` / `$lte` sweeps both see it. */
export const DUE_MARGIN_MS = 1000;
/** Records read per query while re-arming. */
const REARM_BATCH = 500;

/** Wrap a per-record due function. */
export const dueEach =
	(fn: (doc: ArmDoc, now: Date) => DueTimes) =>
	(docs: ArmDoc[], now: Date): Promise<DueTimes[]> =>
		Promise.resolve(docs.map((doc) => fn(doc, now)));

/** `value` as a Date (null when absent or invalid). */
export const dateOf = (value: unknown): Date | null =>
	value instanceof Date && !Number.isNaN(value.getTime()) ? value : null;

/** `date` plus `ms` (null stays null). */
export const plus = (date: Date | null, ms: number): Date | null =>
	date ? new Date(date.getTime() + ms) : null;

export interface ArmWrites {
	cancel: QueueKey[];
	schedule: QueueEntry[];
}

/** Rows to write for records and their due times. */
export function armWrites(
	rule: ArmRule,
	docs: readonly ArmDoc[],
	times: readonly DueTimes[]
): ArmWrites {
	const writes: ArmWrites = { cancel: [], schedule: [] };
	docs.forEach((doc, i) => {
		const key = String(doc._id);
		rule.jobs.forEach((job, j) => {
			const at = times[i]?.[j] ?? null;
			if (at) {
				writes.schedule.push({
					key,
					name: job.name,
					runAt: new Date(at.getTime() + DUE_MARGIN_MS),
				});
			} else {
				writes.cancel.push({ key, name: job.name });
			}
		});
	});
	return writes;
}

const cancelAll = (rule: ArmRule, ids: readonly unknown[]): QueueKey[] =>
	ids.flatMap((id) =>
		rule.jobs.map((job) => ({ key: String(id), name: job.name }))
	);

async function apply(writes: ArmWrites) {
	await Promise.all([scheduleJobs(writes.schedule), cancelJobs(writes.cancel)]);
}

const collectionOf = (name: string) => {
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("no database connection");
	}
	return db.collection(name);
};

/** Apply a rule to changed records: their current state decides (one read per batch). */
export async function armChanged(rule: ArmRule, changes: ChangeEvent[]) {
	const deleted = new Set<string>();
	const touched = new Map<string, unknown>();
	for (const change of changes) {
		const id = change.documentKey?._id;
		if (id === undefined) {
			continue;
		}
		if (change.operationType === "delete") {
			deleted.add(String(id));
			touched.delete(String(id));
		} else {
			deleted.delete(String(id));
			touched.set(String(id), id);
		}
	}
	const ids = [...touched.values()];
	const docs =
		ids.length > 0
			? ((await collectionOf(rule.collection)
					.find(
						{ _id: { $in: ids as never[] } },
						{ projection: rule.projection }
					)
					.toArray()) as ArmDoc[])
			: [];
	const found = new Set(docs.map((d) => String(d._id)));
	const gone = [...deleted, ...ids.filter((id) => !found.has(String(id)))];
	const writes = armWrites(rule, docs, await rule.due(docs, new Date()));
	writes.cancel.push(...cancelAll(rule, gone));
	await apply(writes);
}

/** Re-arm every open record of a rule (fresh start of the job stream). */
export async function rearmOpen(rule: ArmRule): Promise<number> {
	const now = new Date();
	const cursor = collectionOf(rule.collection)
		.find(rule.open(now), { projection: rule.projection })
		.batchSize(REARM_BATCH);
	let batch: ArmDoc[] = [];
	let armed = 0;
	const flush = async () => {
		const writes = armWrites(rule, batch, await rule.due(batch, now));
		await scheduleJobs(writes.schedule);
		armed += writes.schedule.length;
		batch = [];
	};
	for await (const doc of cursor) {
		batch.push(doc as ArmDoc);
		if (batch.length >= REARM_BATCH) {
			await flush();
		}
	}
	await flush();
	return armed;
}

/** The job stream route of an arm rule. */
export function armRoute(rule: ArmRule): StreamRoute {
	return {
		collection: rule.collection,
		fields: rule.fields,
		name: `arm:${rule.collection}`,
		onChanges: (changes) => armChanged(rule, changes),
		onFreshStart: async () => {
			const armed = await rearmOpen(rule);
			log.info({
				action: "job.queue.rearmed",
				armed,
				collection: rule.collection,
			});
		},
		operations: ["insert", "update", "replace", "delete"],
	};
}
