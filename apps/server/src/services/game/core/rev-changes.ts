// Change-stream events to rev bumps (ARCHITECTURE.md §7.2): which registered
// rev watches a change hits, whose player it concerns (current owner and, for
// `beforeImage` watches, the owner before), and the coalesced `$max` bumps of
// a batch, minus what the batch's game event transactions already announced.
import { mongoose, ProfileModel } from "@hype/db";

import type { ChangeEvent } from "../../../lib/change-stream";
import { type RevWatch, registeredRevWatches } from "./registry";
import { bulkBumpRevs, revFromTimestamp } from "./revs";

// Shared change-stream types (lib/change-stream.ts), re-exported for the rev modules and tests.
export type { ChangeEvent } from "../../../lib/change-stream";

/**
 * The event transaction's last write sets `touched` / `hotSections` on its
 * GameEvent row: the watcher reads them from that change (same transaction)
 * and does not re-announce what the batch response already delivered:
 * touched sections carry the commit's rev in the response (and are bumped by
 * `flushBatchRevs`), hot-only sections arrived as hot values (§7.2, finding
 * soak-rev-echo-snapshot-storm).
 */
export const GAME_EVENTS_COLLECTION = "game_events";

/** The only fields `RevWatch.keyOf` reads (documents are looked up with this projection). */
export const KEY_PROJECTION = {
	recipientId: 1,
	steamId: 1,
	userId: 1,
} as const;

/** Collections with a registered rev watch. */
export const watchedCollections = (): string[] => [
	...new Set(registeredRevWatches().map((w) => w.collection)),
];

/** Collections with a `beforeImage` rev watch. */
export const beforeImageCollections = (): string[] => [
	...new Set(
		registeredRevWatches()
			.filter((w) => w.beforeImage)
			.map((w) => w.collection)
	),
];

/** `<lsid>:<txnNumber>` of a transactional change (null outside transactions). */
export function txnKeyOf(change: ChangeEvent): string | null {
	const id = change.lsid?.id as
		| { toString?: (encoding?: string) => string }
		| undefined;
	if (!id || change.txnNumber === undefined || change.txnNumber === null) {
		return null;
	}
	const raw =
		typeof id.toString === "function" ? id.toString("hex") : String(id);
	return `${raw}:${String(change.txnNumber)}`;
}

/** Add the `steamId|section` pairs of a `touched` / `hotSections` value. */
function addAnnounced(set: Set<string>, list: unknown): void {
	if (!Array.isArray(list)) {
		return;
	}
	for (const entry of list as ({
		sections?: unknown;
		steamId?: unknown;
	} | null)[]) {
		if (typeof entry?.steamId === "string" && Array.isArray(entry.sections)) {
			for (const section of entry.sections) {
				set.add(`${entry.steamId}|${String(section)}`);
			}
		}
	}
}

/** `steamId|section` pairs a game event transaction already announced. */
function coveredByGameEvents(changes: ChangeEvent[]): Map<string, Set<string>> {
	const covered = new Map<string, Set<string>>();
	for (const change of changes) {
		const key =
			change.ns?.coll === GAME_EVENTS_COLLECTION ? txnKeyOf(change) : null;
		if (!key) {
			continue;
		}
		const fields = change.updateDescription?.updatedFields ?? {};
		const set = covered.get(key) ?? new Set<string>();
		addAnnounced(set, fields.touched);
		addAnnounced(set, fields.hotSections);
		covered.set(key, set);
	}
	return covered;
}

interface Key {
	steamId?: string;
	userId?: string;
}

interface PendingBump {
	key: Key;
	rev: string;
	sections: readonly string[];
	/** `steamId|section` pairs its game event transaction already announced. */
	skip?: Set<string>;
}

/** An update of nothing but the watch's `ignoreFields`. */
function onlyIgnored(watch: RevWatch, change: ChangeEvent): boolean {
	const { ignoreFields } = watch;
	if (change.operationType !== "update" || !ignoreFields) {
		return false;
	}
	const changed = [
		...Object.keys(change.updateDescription?.updatedFields ?? {}),
		...(change.updateDescription?.removedFields ?? []),
	];
	return changed.length > 0 && changed.every((f) => ignoreFields.includes(f));
}

function watchesFor(change: ChangeEvent) {
	const coll = change.ns?.coll;
	const updated = Object.keys(change.updateDescription?.updatedFields ?? {});
	const deleted = change.operationType === "delete";
	return registeredRevWatches().filter(
		(watch) =>
			watch.collection === coll &&
			(!deleted || watch.beforeImage === true) &&
			!onlyIgnored(watch, change) &&
			!(
				change.operationType === "update" &&
				watch.fields &&
				!updated.some((f) =>
					watch.fields?.some((w) => f === w || f.startsWith(`${w}.`))
				)
			)
	);
}

/** Current key fields of updated documents, one `$in` read per collection. */
async function lookupKeyDocs(
	changes: ChangeEvent[]
): Promise<Map<string, Record<string, unknown>>> {
	const { db } = mongoose.connection;
	const byColl = new Map<string, unknown[]>();
	for (const change of changes) {
		const coll = change.ns?.coll;
		const id = change.documentKey?._id;
		if (
			coll &&
			id !== undefined &&
			!change.fullDocument &&
			change.operationType !== "delete"
		) {
			byColl.set(coll, [...(byColl.get(coll) ?? []), id]);
		}
	}
	const docs = new Map<string, Record<string, unknown>>();
	if (!db) {
		return docs;
	}
	await Promise.all(
		[...byColl].map(async ([coll, ids]) => {
			const rows = await db
				.collection(coll)
				.find({ _id: { $in: ids as never[] } }, { projection: KEY_PROJECTION })
				.toArray();
			for (const row of rows) {
				docs.set(`${coll}:${String(row._id)}`, row);
			}
		})
	);
	return docs;
}

/**
 * Bumps of one watch for one change: the current owner (null when deleted
 * since) and, for `beforeImage` watches, the owner before the change
 * (deletes, trades).
 */
function watchBumps(
	watch: RevWatch,
	doc: Record<string, unknown> | null | undefined,
	before: Record<string, unknown> | null,
	rev: string
): PendingBump[] {
	const docs = watch.beforeImage && before ? [doc, before] : [doc];
	const seen = new Set<string>();
	const out: PendingBump[] = [];
	for (const d of docs) {
		const key = d ? watch.keyOf(d) : null;
		const id = key?.steamId ?? (key?.userId ? `u:${key.userId}` : "");
		if (key && id && !seen.has(id)) {
			seen.add(id);
			out.push({ key, rev, sections: watch.sections });
		}
	}
	return out;
}

/** SteamIDs of the user ids among `pending` (one Profile query). */
async function steamIdsOf(
	pending: PendingBump[]
): Promise<Map<string, string>> {
	const userIds = [
		...new Set(
			pending.flatMap((p) =>
				!p.key.steamId && p.key.userId ? [p.key.userId] : []
			)
		),
	].filter((id) => mongoose.isValidObjectId(id));
	const steamIdByUser = new Map<string, string>();
	if (userIds.length === 0) {
		return steamIdByUser;
	}
	const profiles = await ProfileModel.find({ userId: { $in: userIds } })
		.select("steamId userId")
		.lean();
	for (const p of profiles) {
		steamIdByUser.set(String(p.userId), p.steamId);
	}
	return steamIdByUser;
}

/** Highest rev per (player, section). */
function coalesceBumps(
	pending: PendingBump[],
	steamIdByUser: Map<string, string>
): Map<string, Map<string, string>> {
	const bumps = new Map<string, Map<string, string>>();
	for (const { key, rev, sections, skip } of pending) {
		const steamId =
			key.steamId || (key.userId ? steamIdByUser.get(key.userId) : undefined);
		if (!steamId) {
			continue;
		}
		const revs = bumps.get(steamId) ?? new Map<string, string>();
		for (const section of sections) {
			if (skip?.has(`${steamId}|${section}`)) {
				continue;
			}
			const current = revs.get(section);
			if (!current || rev > current) {
				revs.set(section, rev);
			}
		}
		if (revs.size > 0) {
			bumps.set(steamId, revs);
		}
	}
	return bumps;
}

/**
 * Apply a batch of change-stream events to the registered rev watches: the
 * documents of updates are read once per collection (key fields only, instead
 * of `fullDocument: "updateLookup"` per change), user ids are resolved to
 * SteamIDs in one query, and the bumps are coalesced per player into one
 * bulkWrite (`$max`, so order inside the batch does not matter).
 */
export async function applyChanges(changes: ChangeEvent[]): Promise<number> {
	const covered = coveredByGameEvents(changes);
	const relevant = changes.flatMap((change) => {
		const rev = revFromTimestamp(change.clusterTime);
		const watches = rev ? watchesFor(change) : [];
		return rev && watches.length ? [{ change, rev, watches }] : [];
	});
	if (relevant.length === 0) {
		return 0;
	}
	const looked = await lookupKeyDocs(relevant.map((r) => r.change));
	const pending: PendingBump[] = [];
	for (const { change, rev, watches } of relevant) {
		const before = change.fullDocumentBeforeChange ?? null;
		const doc =
			change.operationType === "delete"
				? null
				: (change.fullDocument ??
					looked.get(`${change.ns?.coll}:${String(change.documentKey?._id)}`));
		const txn = txnKeyOf(change);
		const skip = txn ? covered.get(txn) : undefined;
		for (const watch of watches) {
			for (const bump of watchBumps(watch, doc, before, rev)) {
				pending.push(skip ? { ...bump, skip } : bump);
			}
		}
	}
	const bumps = coalesceBumps(pending, await steamIdsOf(pending));
	await bulkBumpRevs(bumps);
	return bumps.size;
}

/** Apply one change-stream event (tests and callers outside the watcher). */
export async function handleChange(change: ChangeEvent): Promise<void> {
	await applyChanges([change]);
}
