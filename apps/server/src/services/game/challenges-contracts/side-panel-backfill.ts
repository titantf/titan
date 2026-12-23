// One-time data step (titantf/titan#1419): the in-game side panel is on Auto
// for everyone until they pick Manual by hand. An earlier step, also #1419, put
// the players who tracked something of their own on Manual; this one takes that
// back. It wrote the same time on every profile and in its marker, so a profile
// with exactly that time was never touched by its player since: only those lose
// the value, and a missing value reads as Auto (no default in the database). A
// choice made by hand has its own time and stays. A marker in `data_migrations`
// makes a re-run a single read; the `side-panel-auto-default` job runs it at
// each deploy (jobs/pkg-challenges.ts).
import { mongoose, ProfileModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

/** The earlier step's marker: `at` is the time it wrote on each profile. */
export const MANUAL_MIGRATION_ID = "side-panel-manual-1419";
export const SIDE_PANEL_MIGRATION_ID = "side-panel-auto-1419";

/** `gameSettings.sidePanel`: only what the player tracks. */
const MANUAL = 0;

interface Marker {
	_id: string;
	at: Date;
	changed: number;
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

/** How many players went back to Auto; null when the marker says it already ran. */
export async function resetSidePanelsOnce(
	now: Date
): Promise<{ changed: number } | null> {
	if (await markers().findOne({ _id: SIDE_PANEL_MIGRATION_ID })) {
		return null;
	}
	const earlier = await markers().findOne({ _id: MANUAL_MIGRATION_ID });
	let changed = 0;
	if (earlier) {
		const result = await ProfileModel.updateMany(
			{
				"gameSettings.sidePanel": MANUAL,
				"gameSettingsUpdatedAt.sidePanel": earlier.at,
			},
			{
				$unset: {
					"gameSettings.sidePanel": "",
					"gameSettingsUpdatedAt.sidePanel": "",
				},
			}
		);
		changed = result.modifiedCount;
	}
	await markers()
		.insertOne({ _id: SIDE_PANEL_MIGRATION_ID, at: now, changed })
		.catch((error: unknown) => {
			// Another run finished first: same result.
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		});
	return { changed };
}
