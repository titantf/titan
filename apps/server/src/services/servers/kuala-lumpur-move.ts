// One-time data step (#1190): the MvM server and the Idle server moved from
// Hong Kong to Kuala Lumpur, and their registry rows still said Hong Kong. They
// get Malaysia's code and flag, and a stored display name says MY. The region
// stays SEA, so they list under Southeast Asia (serverRegion in ./format.ts).
// The x1000 server stays in Hong Kong. A row staff already changed is left
// alone, and a marker in `data_migrations` makes a re-run a no-op, so a later
// staff edit stays too. The `server-kuala-lumpur-move` job runs it at each
// deploy (jobs/pkg-servers.ts).
import { GameServerModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

export const KUALA_LUMPUR_MOVE_ID = "server-kuala-lumpur-move";
/** The registry addresses of the two servers that moved. */
export const MOVED_ADDRESSES: readonly string[] = [
	"mvm.titan.tf:27015",
	"idle.titan.tf:27015",
];
const OLD_NAME = /^titan\.tf HK\b/;

interface Marker {
	_id: string;
	at: Date;
	/** The servers whose row was changed (for an undo). */
	servers: string[];
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

async function runOnce(
	now: Date,
	session: mongoose.ClientSession
): Promise<string[] | null> {
	const ran = await markers().findOne(
		{ _id: KUALA_LUMPUR_MOVE_ID },
		{ session }
	);
	if (ran) {
		return null;
	}
	const rows = await GameServerModel.find(
		{ address: { $in: [...MOVED_ADDRESSES] }, countryId: "HK" },
		{ _id: 1, alias: 1 },
		{ session }
	).lean();
	if (rows.length > 0) {
		await GameServerModel.bulkWrite(
			rows.map((row) => ({
				updateOne: {
					filter: { _id: row._id, countryId: "HK" },
					update: {
						$set: {
							alias: (row.alias ?? "").replace(OLD_NAME, "titan.tf MY"),
							countryId: "MY",
							flagId: "my",
						},
					},
				},
			})),
			{ session }
		);
	}
	const servers = rows.map((row) => String(row._id));
	await markers().insertOne(
		{ _id: KUALA_LUMPUR_MOVE_ID, at: now, servers },
		{ session }
	);
	return servers;
}

/** Set once this process saw the marker, so the job stops asking. */
let done = false;

/** Run the step once; null when it ran before (here or on another replica). */
export async function moveToKualaLumpurOnce(
	now = new Date()
): Promise<string[] | null> {
	if (done) {
		return null;
	}
	try {
		const servers = await withTransaction((session) => runOnce(now, session));
		done = true;
		return servers;
	} catch (error) {
		// Another replica wrote the marker first.
		if (isDuplicateKeyError(error)) {
			done = true;
			return null;
		}
		throw error;
	}
}

/** Tests: forget that this process saw the marker. */
export function resetKualaLumpurMoveMemo() {
	done = false;
}
