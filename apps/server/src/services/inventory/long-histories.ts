// What was added up from a player's item history, kept for the players with a
// long one (#4195): the pages of two collections went through 27,000 to 33,000
// entries each time somebody opened them.
//
// The history is append-only (packages/db item-history.ts refuses every update
// and delete). So everything up to a moment is added up once and kept, and each
// look adds up only the copies that have an entry since then: once with those
// entries and once without, and the difference goes on top.
//
// An entry can also come in late, with a time before that moment. Counting the
// entries up to it shows that, and reads the index only: another number than
// before means all is added up again. They are counted before they are read, so
// an entry that comes in between shows at the next look.
import { ItemHistoryModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

/** What the history says of one item of a player. Each number counts serials. */
export interface HistoryCount {
	_id: ObjectId;
	broken: number;
	/** Serials that were theirs and are not in the inventory. */
	gone: number;
	/** They held a copy that somebody else may have wrapped before. */
	received: number;
	/** An entry says a copy of theirs went into the book. */
	slotted: number;
}

/** Only these entries of the player. */
export interface HistoryPart {
	at?: { $lt: Date };
	itemId?: ObjectId;
	serial?: { $in: number[] };
}

type Read = (userId: ObjectId, part?: HistoryPart) => Promise<HistoryCount[]>;

/** Shorter histories are added up each time: that is quick, and nothing is kept. */
const LONG_FROM = 2000;
/** The players opened last. Each result can have a line for every store item. */
const PLAYERS_KEPT = 50;
/** Entries are kept from this age on: a younger one can still be on its way. */
const KEPT_FROM_MS = 10 * 60 * 1000;
/** With more copies than this since the kept moment, a new moment is due. */
const NEW_COPIES = 500;

interface Kept {
	/** The result is of the entries before this moment. */
	before: Date;
	/** How many entries that were. */
	entries: Promise<number>;
	result: Promise<HistoryCount[]>;
}

const countEntries = (userId: ObjectId, before: Date) =>
	ItemHistoryModel.countDocuments({
		at: { $lt: before },
		userIds: userId,
	}).exec();

/** `kept`, with the copies counted `without` new entries now counted `with` them. */
function together(
	kept: HistoryCount[],
	without: HistoryCount[],
	withNew: HistoryCount[]
): HistoryCount[] {
	const sums = new Map(kept.map((count) => [String(count._id), { ...count }]));
	const add = (counts: HistoryCount[], sign: -1 | 1) => {
		for (const count of counts) {
			const key = String(count._id);
			const sum = sums.get(key) ?? {
				_id: count._id,
				broken: 0,
				gone: 0,
				received: 0,
				slotted: 0,
			};
			sum.broken += sign * count.broken;
			sum.gone += sign * count.gone;
			sum.received += sign * count.received;
			sum.slotted += sign * count.slotted;
			sums.set(key, sum);
		}
	};
	add(without, -1);
	add(withNew, 1);
	return [...sums.values()];
}

/** `read` of the whole history, without going through all of a long one again. */
export function keepLongHistories(
	read: Read,
	longFrom = LONG_FROM,
	newCopies = NEW_COPIES
): (userId: ObjectId) => Promise<HistoryCount[]> {
	const kept = new Map<string, Kept>();

	/** Last in the map: opened last. */
	const keep = (key: string, now: Kept) => {
		kept.delete(key);
		kept.set(key, now);
		const [oldest] = kept.keys();
		if (kept.size > PLAYERS_KEPT && oldest) {
			kept.delete(oldest);
		}
	};

	const start = (userId: ObjectId): Kept => {
		const before = new Date(Date.now() - KEPT_FROM_MS);
		const entries = countEntries(userId, before);
		return {
			before,
			entries,
			result: entries.then(() => read(userId, { at: { $lt: before } })),
		};
	};

	const copiesSince = (userId: ObjectId, before: Date) =>
		ItemHistoryModel.distinct("serial", {
			at: { $gte: before },
			userIds: userId,
		}).exec();

	/** The kept result and the copies with a newer entry, unless it is out of date. */
	const lookUp = async (userId: ObjectId, known: Kept) => {
		const [then, entries, serials] = await Promise.all([
			known.entries,
			countEntries(userId, known.before),
			copiesSince(userId, known.before),
		]);
		return then === entries && serials.length <= newCopies
			? { now: known, serials }
			: undefined;
	};

	const startAgain = async (userId: ObjectId, key: string, old?: Kept) => {
		// Somebody else who looked at the same time may have started already.
		let now = kept.get(key);
		if (!now || now === old) {
			const fresh = start(userId);
			fresh.result.catch(() => {
				if (kept.get(key) === fresh) {
					kept.delete(key);
				}
			});
			now = fresh;
		}
		keep(key, now);
		return { now, serials: await copiesSince(userId, now.before) };
	};

	return async (userId) => {
		const key = String(userId);
		const known = kept.get(key);
		if (!known) {
			const all = await ItemHistoryModel.countDocuments({ userIds: userId });
			if (all < longFrom) {
				return read(userId);
			}
		}
		const found = known ? await lookUp(userId, known) : undefined;
		const { now, serials } = found ?? (await startAgain(userId, key, known));
		if (found) {
			keep(key, now);
		}
		if (serials.length === 0) {
			return now.result;
		}
		const copies = { serial: { $in: serials } };
		const [result, without, withNew] = await Promise.all([
			now.result,
			read(userId, { ...copies, at: { $lt: now.before } }),
			read(userId, copies),
		]);
		return together(result, without, withNew);
	};
}
