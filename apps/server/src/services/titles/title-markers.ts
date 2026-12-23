// The `data_migrations` markers of the titles' one-time backfills
// (./role-sync.ts): one row per backfill that has run in full.
import { mongoose } from "@hype/db";

interface MigrationMarker {
	_id: string;
	at: Date;
	changed: number;
}

const markers = () =>
	mongoose.connection.collection<MigrationMarker>("data_migrations");

/** Whether the backfill with marker `id` has run in full. */
export async function hasMarker(id: string): Promise<boolean> {
	const marker = await markers().findOne(
		{ _id: id },
		{ projection: { _id: 1 } }
	);
	return marker !== null;
}

/** Note that it has, once; a second call changes nothing. */
export async function writeMarker(id: string, changed: number): Promise<void> {
	await markers().updateOne(
		{ _id: id },
		{ $setOnInsert: { at: new Date(), changed } },
		{ upsert: true }
	);
}
