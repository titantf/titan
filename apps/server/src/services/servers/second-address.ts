// Who gets the files of a map from the second download address, for all game
// servers together (titantf/titan#3421). Each server keeps its own list too, so
// a join never waits for this one.
import { SecondAddressModel } from "@hype/db";
import {
	SECOND_ADDRESS_DAYS,
	SECOND_ADDRESS_MAX,
	type SecondAddressBody,
	type SecondAddressResponse,
} from "@hype/game-contract";

const KEEP_MS = SECOND_ADDRESS_DAYS * 86_400_000;

/** Adds the marks of one server and answers with the latest of all of them. */
export async function shareSecondAddresses(
	{ keys }: SecondAddressBody,
	now = new Date()
): Promise<SecondAddressResponse> {
	const since = new Date(now.getTime() - KEEP_MS);
	const marks = keys
		// The clock of a server can be ahead: never later than now.
		.map(({ at, key }) => ({
			at: new Date(Math.min(at * 1000, now.getTime())),
			key,
		}))
		.filter(({ at }) => at > since);
	if (marks.length > 0) {
		await SecondAddressModel.bulkWrite(
			marks.map(({ at, key }) => ({
				updateOne: {
					filter: { key },
					update: { $max: { at } },
					upsert: true,
				},
			})),
			{ ordered: false }
		);
	}
	const rows = await SecondAddressModel.find({ at: { $gt: since } })
		.sort({ at: -1 })
		.limit(SECOND_ADDRESS_MAX)
		.lean();
	return {
		keys: rows.map(({ at, key }) => ({
			at: Math.floor(at.getTime() / 1000),
			key,
		})),
	};
}
