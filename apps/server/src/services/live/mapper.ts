// From a MongoDB change to live hints. A route names a collection, the
// operations and fields that count, and how one change of it becomes hint
// specs (./topic-routes.ts is the table). Of the changed document a route
// reads only the fields it lists in `needs`, which are ids (the owner of a
// row, the record it belongs to). Of an update it also gets the change
// itself (which fields were set), to decide whether the change counts. The
// ids decide the audience and the hint's id. Whatever a route returns, the
// hub (./hub.ts) publishes a topic name, user ids and a short record id of a
// fixed shape, so no other value of a document can leave this module.
import type { StreamOperation } from "../../jobs/stream/watcher";
import type { ChangeEvent } from "../../lib/change-stream";
import type { LiveHintSpec } from "./hub";

/** The `needs` fields of a changed document. */
export type LiveDoc = Record<string, unknown>;

export interface LiveRoute {
	collection: string;
	/** A side effect that is not a hint (ending the streams of a session). */
	control?: (change: ChangeEvent) => void;
	/** Updates count only when one of these top-level fields was set or removed. */
	fields?: readonly string[];
	/**
	 * Hint specs of one change. `doc` holds the `needs` fields, or is null
	 * when they could not be read (a delete of a row this process never saw).
	 */
	hints?: (doc: LiveDoc | null, change: ChangeEvent) => LiveHintSpec[];
	name: string;
	/** Id fields of the document the route reads (they rarely change on a row). */
	needs?: readonly string[];
	/**
	 * A side effect that needs the `needs` fields and is not a hint (waking
	 * the game long-polls of a server or a player). `doc` as for `hints`.
	 */
	notify?: (doc: LiveDoc | null, change: ChangeEvent) => void;
	operations: readonly StreamOperation[];
}

export const ANY_CHANGE: readonly StreamOperation[] = [
	"insert",
	"update",
	"replace",
	"delete",
];
export const ADDED_OR_REMOVED: readonly StreamOperation[] = [
	"insert",
	"delete",
];

/** The `_id` of the changed document as a string, or null. */
export function keyOf(change: ChangeEvent): string | null {
	const id = change.documentKey?._id;
	return id === null || id === undefined ? null : String(id);
}

/** An id field of `doc` as a string, or null when it is not set. */
export function idOf(doc: LiveDoc | null, field: string): string | null {
	const value = doc?.[field];
	return value === null || value === undefined ? null : String(value);
}

/** Read `fields` of the documents `ids` of `collection` (one query). */
export type LiveLookup = (
	collection: string,
	ids: unknown[],
	fields: readonly string[]
) => Promise<LiveDoc[]>;

/** Rows whose id fields are remembered until an update sets one of them. */
export const LIVE_DOC_CACHE_SIZE = 20_000;

const pick = (doc: LiveDoc, fields: readonly string[]): LiveDoc => {
	const out: LiveDoc = {};
	for (const field of fields) {
		if (doc[field] !== undefined) {
			out[field] = doc[field];
		}
	}
	return out;
};

/** Did this update set or remove one of `fields`? */
function touches(change: ChangeEvent, fields: readonly string[]): boolean {
	const { removedFields = [], updatedFields = {} } =
		change.updateDescription ?? {};
	return fields.some(
		(field) => field in updatedFields || removedFields.includes(field)
	);
}

/**
 * The id fields of changed documents: from the change itself (inserts carry
 * the document), from a bounded cache, or from one read per collection and
 * batch. A deleted row is only known when it was seen before.
 */
export class LiveDocResolver {
	private readonly cache = new Map<string, LiveDoc>();
	private readonly lookup: LiveLookup;
	private readonly needs = new Map<string, string[]>();
	private readonly size: number;

	constructor(
		routes: readonly LiveRoute[],
		lookup: LiveLookup,
		size = LIVE_DOC_CACHE_SIZE
	) {
		this.lookup = lookup;
		this.size = size;
		for (const route of routes) {
			if (route.needs?.length) {
				const fields = this.needs.get(route.collection) ?? [];
				this.needs.set(route.collection, [
					...new Set([...fields, ...route.needs]),
				]);
			}
		}
	}

	/** Every field some route needs, per collection. */
	fieldsOf(collection: string): readonly string[] {
		return this.needs.get(collection) ?? [];
	}

	/** Every field any route needs (the change stream keeps only these of a document). */
	allFields(): string[] {
		return [...new Set([...this.needs.values()].flat())].sort();
	}

	private remember(key: string, doc: LiveDoc) {
		this.cache.delete(key);
		this.cache.set(key, doc);
		if (this.cache.size > this.size) {
			const oldest = this.cache.keys().next().value;
			if (oldest !== undefined) {
				this.cache.delete(oldest);
			}
		}
	}

	/**
	 * The `needs` fields of each change's document, keyed by
	 * `<collection>:<id>`. Changes of collections no route needs fields of are
	 * skipped. A failed read leaves its documents unknown.
	 */
	async resolve(
		changes: readonly ChangeEvent[]
	): Promise<Map<string, LiveDoc>> {
		const known = new Map<string, LiveDoc>();
		const missing = new Map<string, Map<string, unknown>>();
		const deleted: string[] = [];
		for (const change of changes) {
			const collection = change.ns?.coll ?? "";
			const fields = this.needs.get(collection);
			const id = keyOf(change);
			if (!(fields && id)) {
				continue;
			}
			const key = `${collection}:${id}`;
			if (change.operationType === "delete") {
				deleted.push(key);
			}
			// A post made guild-only: what was remembered is wrong from here on.
			if (touches(change, fields)) {
				this.cache.delete(key);
				known.delete(key);
			}
			const cached = this.cache.get(key);
			if (change.fullDocument) {
				const doc = pick(change.fullDocument, fields);
				this.remember(key, doc);
				known.set(key, doc);
			} else if (cached) {
				known.set(key, cached);
			} else if (change.operationType !== "delete") {
				const ids = missing.get(collection) ?? new Map<string, unknown>();
				ids.set(id, change.documentKey?._id);
				missing.set(collection, ids);
			}
		}
		await Promise.all(
			[...missing].map(async ([collection, ids]) => {
				const fields = this.needs.get(collection) ?? [];
				const docs = await this.lookup(
					collection,
					[...ids.values()],
					fields
				).catch(() => [] as LiveDoc[]);
				for (const row of docs) {
					const key = `${collection}:${String(row._id)}`;
					const doc = pick(row, fields);
					this.remember(key, doc);
					known.set(key, doc);
				}
			})
		);
		for (const key of deleted) {
			this.cache.delete(key);
		}
		return known;
	}
}

/** The `needs` fields of `change`'s document for `route`, or null. */
function docOf(
	route: LiveRoute,
	change: ChangeEvent,
	docs: ReadonlyMap<string, LiveDoc>
): LiveDoc | null {
	const id = keyOf(change);
	if (!(id && route.needs?.length)) {
		return null;
	}
	return docs.get(`${route.collection}:${id}`) ?? null;
}

/** The hint specs of `change` for `route` (a route that throws yields none). */
export function specsOf(
	route: LiveRoute,
	change: ChangeEvent,
	docs: ReadonlyMap<string, LiveDoc>
): LiveHintSpec[] {
	if (!route.hints) {
		return [];
	}
	try {
		return route.hints(docOf(route, change, docs), change);
	} catch {
		return [];
	}
}

/** Run the `notify` side effect of `route` for `change` (it may not throw out). */
export function notifyOf(
	route: LiveRoute,
	change: ChangeEvent,
	docs: ReadonlyMap<string, LiveDoc>
): void {
	if (!route.notify) {
		return;
	}
	try {
		route.notify(docOf(route, change, docs), change);
	} catch {
		// a side effect never stops the hints of the batch
	}
}
