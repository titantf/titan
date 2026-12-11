/**
 * Index management. Several exactly-once guards (purchases, claims, tickets,
 * idempotency keys…) rely solely on unique indexes, so a missing one must
 * fail loudly instead of silently disabling the guard.
 */
import mongoose from "mongoose";

export interface IndexIssue {
	collection: string;
	error?: string;
	key: Record<string, unknown>;
	model: string;
}

interface ExistingIndex {
	expireAfterSeconds?: number;
	key: Record<string, unknown>;
	name?: string;
	partialFilterExpression?: Record<string, unknown>;
	unique?: boolean;
}

const sameKey = (a: Record<string, unknown>, b: Record<string, unknown>) =>
	JSON.stringify(a) === JSON.stringify(b);

const samePartialFilter = (
	a: Record<string, unknown> | undefined,
	b: Record<string, unknown> | undefined
) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * An existing index enforces a declared unique one only if it has the same key,
 * is itself unique and covers the same documents (same partial filter). A
 * plain index on the same key — e.g. left behind by an older schema — does
 * not guard anything.
 */
const satisfiesUnique = (
	index: ExistingIndex,
	key: Record<string, unknown>,
	options: Record<string, unknown> | undefined
) =>
	sameKey(index.key, key) &&
	index.unique === true &&
	samePartialFilter(
		index.partialFilterExpression,
		options?.partialFilterExpression as Record<string, unknown> | undefined
	);

/**
 * Every unique index declared by the registered models that is absent in the
 * database (or present only as a non-unique index / with another partial filter).
 */
export async function findMissingUniqueIndexes(): Promise<IndexIssue[]> {
	const perModel = await Promise.all(
		Object.values(mongoose.models).map(async (model) => {
			const declared = model.schema
				.indexes()
				.filter(([, options]) => Boolean(options?.unique));
			if (declared.length === 0) {
				return [];
			}
			const existing = (await model.collection
				.indexes()
				.catch(() => [])) as ExistingIndex[];
			return declared
				.filter(
					([key, options]) =>
						!existing.some((index) => satisfiesUnique(index, key, options))
				)
				.map(([key]) => ({
					collection: model.collection.collectionName,
					key,
					model: model.modelName,
				}));
		})
	);
	const missing: IndexIssue[] = perModel.flat();
	return missing;
}

const indexName = (
	key: Record<string, unknown>,
	options: Record<string, unknown> | undefined
) =>
	typeof options?.name === "string"
		? options.name
		: Object.entries(key)
				.map(([field, dir]) => `${field}_${String(dir)}`)
				.join("_");

/**
 * Drop indexes whose key and name match a declared index but whose
 * `partialFilterExpression` changed, so `createIndexes` can rebuild them
 * (MongoDB refuses to redefine an index under the same name). Returns the
 * names of the dropped indexes.
 */
export async function dropChangedIndexes(model: {
	collection: mongoose.Collection;
	schema: mongoose.Schema;
}): Promise<string[]> {
	const existing = (await model.collection
		.indexes()
		.catch(() => [])) as ExistingIndex[];
	const dropped: string[] = [];
	for (const [key, options] of model.schema.indexes()) {
		const name = indexName(key, options);
		const current = existing.find(
			(index) => index.name === name && sameKey(index.key, key)
		);
		if (!current) {
			continue;
		}
		const uniqueChanged =
			Boolean(options?.unique) !== (current.unique === true);
		if (
			uniqueChanged ||
			!samePartialFilter(
				current.partialFilterExpression,
				options?.partialFilterExpression as Record<string, unknown> | undefined
			)
		) {
			// biome-ignore lint/performance/noAwaitInLoops: rare, one index at a time
			await model.collection.dropIndex(name);
			dropped.push(name);
		}
	}
	return dropped;
}

/**
 * Apply a changed `expireAfterSeconds` of a declared TTL index in place
 * (`collMod`), because `createIndexes` refuses to redefine an index under the
 * same name and a rebuild of a large TTL index is not needed. Returns the
 * names of the updated indexes.
 */
export async function updateChangedTtls(model: {
	collection: mongoose.Collection;
	db: mongoose.Connection;
	schema: mongoose.Schema;
}): Promise<string[]> {
	const existing = (await model.collection
		.indexes()
		.catch(() => [])) as ExistingIndex[];
	const updated: string[] = [];
	for (const [key, options] of model.schema.indexes()) {
		const ttl = options?.expireAfterSeconds;
		if (typeof ttl !== "number") {
			continue;
		}
		const name = indexName(key, options);
		const current = existing.find(
			(index) => index.name === name && sameKey(index.key, key)
		);
		if (
			current?.expireAfterSeconds === undefined ||
			current.expireAfterSeconds === ttl
		) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: rare, one index at a time
		await model.db.db?.command({
			collMod: model.collection.collectionName,
			index: { expireAfterSeconds: ttl, name },
		});
		updated.push(name);
	}
	return updated;
}

/**
 * Build every model's indexes. `drop: true` uses `syncIndexes` (also drops
 * indexes no longer declared, e.g. removed redundant ones). Returns failures
 * instead of throwing so callers can report all of them.
 */
export async function ensureIndexes({
	drop = false,
}: {
	drop?: boolean;
} = {}): Promise<IndexIssue[]> {
	const failures: IndexIssue[] = [];
	for (const model of Object.values(mongoose.models)) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: build one collection at a time to limit load
			await model.createCollection().catch(() => undefined);
			await (
				model as { beforeSyncIndexes?: () => Promise<void> }
			).beforeSyncIndexes?.();
			await dropChangedIndexes(model);
			await updateChangedTtls(model);
			if (drop) {
				await model.syncIndexes();
			} else {
				await model.createIndexes();
			}
		} catch (error) {
			failures.push({
				collection: model.collection.collectionName,
				error: error instanceof Error ? error.message : String(error),
				key: {},
				model: model.modelName,
			});
		}
	}
	return failures;
}
