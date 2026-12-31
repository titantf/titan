// The few copies of one player that have a mark (an effect, a paint, a name of
// their own), read from the small index each mark has (@hype/db
// models/inventory-indexes.ts). Each mark is a query of its own that names its
// index. In one `$or` MongoDB keeps the index it chose for a part the first
// time, often for a player with a few copies, and never looks at that choice
// again: for a player with thousands it then reads every copy (#5017).
import { InventoryItemModel, type mongoose } from "@hype/db";

interface MarkRead {
	/** Its keys, or its name when it has one. */
	index: Record<string, 1 | -1> | string;
	/** Written as the index's own filter is, or MongoDB cannot use it. */
	query: Record<string, unknown>;
}

const READS = {
	name: {
		index: { userId: 1, "customName.at": 1 },
		query: { "customName.at": { $exists: true } },
	},
	paint: {
		index: { userId: 1, "paint.key": 1 },
		query: { "paint.key": { $gt: "" } },
	},
	present: {
		index: { userId: 1, "wrap.by": 1, _id: 1 },
		query: { "wrap.by": { $type: "objectId" } },
	},
	shiny: {
		index: { userId: 1, shiny: 1, _id: 1 },
		query: { shiny: true },
	},
	size: {
		index: { userId: 1, "titleSize.percent": 1 },
		query: { "titleSize.percent": { $gt: 0 } },
	},
	strange: {
		index: "userId_1_strange",
		query: { "strange.at": { $exists: true } },
	},
	styles: {
		index: { userId: 1, styles: 1 },
		query: { "styles.0": { $exists: true } },
	},
	text: {
		index: { userId: 1, "customText.at": 1 },
		query: { "customText.at": { $exists: true } },
	},
	unusual: {
		index: { userId: 1, unusual: 1, _id: 1 },
		query: { unusual: { $gt: 0 } },
	},
} satisfies Record<string, MarkRead>;

export type Mark = keyof typeof READS;

/** The marks of a copy that looks different from the item itself. */
export const CHANGED_LOOK: readonly Mark[] = [
	"unusual",
	"paint",
	"size",
	"styles",
];

interface ReadOptions {
	/** Copies to read as well, with a mark or without. */
	ids?: readonly unknown[];
	session?: mongoose.ClientSession | null;
}

/**
 * The copies of `own` (which names the player) with one of `marks` or an id of
 * `ids`, each once, the oldest first.
 */
export async function markedCopies<T extends { _id: unknown }>(
	own: Record<string, unknown>,
	marks: readonly Mark[],
	fields: Record<string, 1>,
	{ ids = [], session = null }: ReadOptions = {}
): Promise<T[]> {
	const reads: MarkRead[] = marks.map((mark) => READS[mark]);
	if (ids.length > 0) {
		reads.push({ index: { _id: 1 }, query: { _id: { $in: ids } } });
	}
	const read = ({ index, query }: MarkRead) =>
		InventoryItemModel.find({ ...own, ...query }, fields)
			.hint(index)
			.session(session)
			.lean<T[]>();
	const found: T[][] = [];
	if (session) {
		for (const one of reads) {
			// biome-ignore lint/performance/noAwaitInLoops: a transaction takes one read at a time
			found.push(await read(one));
		}
	} else {
		found.push(...(await Promise.all(reads.map(read))));
	}
	const copies = new Map(found.flat().map((copy) => [String(copy._id), copy]));
	return [...copies]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([, copy]) => copy);
}

/**
 * The copies of `own` that can be the worn one (./worn-copy.ts): those of `ids`
 * and those that look different, never the whole stack.
 */
export const wornCandidates = <T extends { _id: unknown }>(
	own: Record<string, unknown>,
	ids: readonly unknown[],
	fields: Record<string, 1>,
	session?: mongoose.ClientSession | null
): Promise<T[]> => markedCopies<T>(own, CHANGED_LOOK, fields, { ids, session });
