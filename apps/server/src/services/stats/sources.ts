// Aggregation helpers over other packages' models (social, forum, casino, …).
// Stats only reads these collections; every query uses the owning package's
// real field names so a rename is a type/test failure, not a silent zero.
import type { mongoose } from "@hype/db";

type PipelineStage = mongoose.PipelineStage;
type ObjectId = mongoose.Types.ObjectId;

/** Anything with Model#aggregate (every Mongoose model). */
export type Aggregatable = Pick<
	mongoose.Model<unknown>,
	"aggregate" | "collection"
>;

/**
 * Visible rows of posts, comments, forum threads and forum comments
 * (`deleted`: 0 visible, 1 deleted by the author, 2 deleted by staff).
 * Legacy load_statistics.php / activity.php counted `deleted = 0`.
 */
export const NOT_DELETED = { deleted: { $in: [0, null] } } as const;

const prefixed = (prefix: string, filter: Record<string, unknown>) =>
	Object.fromEntries(
		Object.entries(filter).map(([k, v]) => [`${prefix}.${k}`, v])
	);

/** A child collection (likes, subscriptions, reactions) pointing at a parent with an author. */
export interface LinkSpec {
	child: Aggregatable;
	/** Child field holding the parent's _id (e.g. `postId`). */
	link: string;
	parent: Aggregatable;
	/** Which rows of the parent collection count (posts and replies share one). */
	parentMatch?: Record<string, unknown>;
}

/** Child rows whose parent is still visible (lookup + NOT_DELETED on the parent). */
function joinVisibleParent(spec: LinkSpec): PipelineStage[] {
	return [
		{
			$lookup: {
				as: "_parent",
				foreignField: "_id",
				from: spec.parent.collection.collectionName,
				localField: spec.link,
			},
		},
		{ $unwind: "$_parent" },
		{
			$match: prefixed("_parent", { ...NOT_DELETED, ...spec.parentMatch }),
		},
	];
}

const toCounts = (rows: { _id: unknown; n: number }[]) => {
	const counts = new Map<string, number>();
	for (const r of rows) {
		if (r._id !== null && r._id !== undefined) {
			counts.set(String(r._id), r.n);
		}
	}
	return counts;
};

/** COUNT(child JOIN parent WHERE parent visible). */
export async function countLinkedTotal(spec: LinkSpec): Promise<number> {
	const [row] = await spec.child.aggregate<{ n: number }>([
		...joinVisibleParent(spec),
		{ $count: "n" },
	]);
	return row?.n ?? 0;
}

/** Child rows given by each of `userIds` (child `userId`) on visible parents → Map<userId, n>. */
export async function countLinkedGiven(
	spec: LinkSpec,
	userIds: ObjectId[]
): Promise<Map<string, number>> {
	return toCounts(
		await spec.child.aggregate<{ _id: unknown; n: number }>([
			{ $match: { userId: { $in: userIds } } },
			...joinVisibleParent(spec),
			{ $group: { _id: "$userId", n: { $sum: 1 } } },
		])
	);
}

/**
 * Child rows received on visible parents authored by each of `userIds`
 * (parent `authorId`), excluding the author's own → Map<authorId, n>.
 * (Legacy activity.php counted only self-likes here, a bug.)
 */
export async function countLinkedReceived(
	spec: LinkSpec,
	userIds: ObjectId[]
): Promise<Map<string, number>> {
	// From the authors' own rows (indexed), never from every like on the site:
	// that read 28,000 likes for each board and took up to 20 s (#1467).
	return toCounts(
		await spec.parent.aggregate<{ _id: unknown; n: number }>([
			{
				$match: {
					...NOT_DELETED,
					...spec.parentMatch,
					authorId: { $in: userIds },
				},
			},
			{ $project: { authorId: 1 } },
			{
				$lookup: {
					as: "_child",
					foreignField: spec.link,
					from: spec.child.collection.collectionName,
					localField: "_id",
				},
			},
			{ $unwind: "$_child" },
			{ $match: { $expr: { $ne: ["$_child.userId", "$authorId"] } } },
			{ $group: { _id: "$authorId", n: { $sum: 1 } } },
		])
	);
}

/** COUNT(*) WHERE `field` ∈ userIds AND extra, grouped by `field` → Map<userId, n>. */
export async function countByUserField(
	model: Aggregatable,
	field: string,
	userIds: ObjectId[] | null,
	extra: Record<string, unknown> = {}
): Promise<Map<string, number>> {
	return toCounts(
		await model.aggregate<{ _id: unknown; n: number }>([
			{
				$match: {
					...extra,
					...(userIds ? { [field]: { $in: userIds } } : {}),
				},
			},
			{ $group: { _id: `$${field}`, n: { $sum: 1 } } },
		])
	);
}

/** SUM(`expr`) over the rows matching `match` (0 when none). */
export async function sumWhere(
	model: Aggregatable,
	expr: unknown,
	match: Record<string, unknown> = {}
): Promise<number> {
	const [row] = await model.aggregate<{ n: number }>([
		{ $match: match },
		{ $group: { _id: null, n: { $sum: expr } } },
	]);
	return row?.n ?? 0;
}
