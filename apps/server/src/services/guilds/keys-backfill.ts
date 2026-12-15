// One-off for guilds created before the look-alike keys: give every guild
// its `tagLookKey` and `nameLookKey` (@hype/contracts/guild-keys). Run by
// `bun run --cwd apps/server guilds:backfill-keys [--write]`.
//
// Two existing guilds whose tags (or names) read the same cannot both hold
// the key under the unique index: the older guild gets it, the newer one is
// listed as a clash and left without that key until staff rename it
// (PATCH /api/guilds/admin/:id), then a second run fills it. Idempotent: a
// second run reports 0 to update.
import { guildLookKey } from "@hype/contracts/guild-keys";
import { GuildModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

interface Row {
	_id: ObjectId;
	createdAt?: Date;
	name: string;
	nameLookKey?: string | null;
	tag: string;
	tagLookKey?: string | null;
}

export interface GuildKeyClash {
	field: "name" | "tag";
	/** Tag of the newer guild, left without this key. */
	tag: string;
	/** Tag of the older guild that keeps the key. */
	with: string;
}

export interface GuildKeyBackfill {
	clashes: GuildKeyClash[];
	scanned: number;
	/** Guilds whose keys were already right. */
	unchanged: number;
	/** Guilds written (or that would be, on a dry run). */
	updated: number;
}

type KeyField = "nameLookKey" | "tagLookKey";
type Ops = Parameters<typeof GuildModel.bulkWrite>[0];

/** Oldest first, so the first guild to take a key keeps it. */
const byAge = (a: Row, b: Row) =>
	(a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) ||
	String(a._id).localeCompare(String(b._id));

type Owners = Record<KeyField, Map<string, Row>>;

interface RowPlan {
	set: Partial<Record<KeyField, string>>;
	unset: Partial<Record<KeyField, 1>>;
}

/** What one guild needs written; claims its free keys in `owners`. */
function planRow(row: Row, owners: Owners, clashes: GuildKeyClash[]): RowPlan {
	const plan: RowPlan = { set: {}, unset: {} };
	for (const [field, source, label] of [
		["tagLookKey", row.tag, "tag"],
		["nameLookKey", row.name, "name"],
	] as const) {
		const key = guildLookKey(source);
		const holder = key === "" ? undefined : owners[field].get(key);
		if (holder) {
			clashes.push({ field: label, tag: row.tag, with: holder.tag });
		}
		if (key === "" || holder) {
			// Left without the key; a key it holds now belongs to the older guild.
			if (row[field]) {
				plan.unset[field] = 1;
			}
			continue;
		}
		owners[field].set(key, row);
		if (row[field] === key) {
			continue;
		}
		plan.set[field] = key;
		// A stale key is cleared first so no write meets another guild's old key.
		if (row[field]) {
			plan.unset[field] = 1;
		}
	}
	return plan;
}

const isEmpty = (record: object) => Object.keys(record).length === 0;

export async function backfillGuildKeys({
	write,
}: {
	write: boolean;
}): Promise<GuildKeyBackfill> {
	const rows = (
		await GuildModel.find({}, "tag name tagLookKey nameLookKey createdAt")
			.lean<Row[]>()
			.exec()
	).sort(byAge);
	const owners: Owners = { nameLookKey: new Map(), tagLookKey: new Map() };
	const clashes: GuildKeyClash[] = [];
	const sets: Ops = [];
	const unsets: Ops = [];
	let updated = 0;
	for (const row of rows) {
		const { set, unset } = planRow(row, owners, clashes);
		const filter = { _id: row._id };
		if (!(isEmpty(set) && isEmpty(unset))) {
			updated += 1;
		}
		if (!isEmpty(unset)) {
			unsets.push({ updateOne: { filter, update: { $unset: unset } } });
		}
		if (!isEmpty(set)) {
			sets.push({ updateOne: { filter, update: { $set: set } } });
		}
	}
	// Unsets first: a key passing to the older guild must be free first.
	if (write && unsets.length > 0) {
		await GuildModel.bulkWrite(unsets, { ordered: true });
	}
	if (write && sets.length > 0) {
		await GuildModel.bulkWrite(sets, { ordered: true });
	}
	return {
		clashes,
		scanned: rows.length,
		unchanged: rows.length - updated,
		updated,
	};
}
