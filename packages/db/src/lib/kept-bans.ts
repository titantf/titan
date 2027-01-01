// Bans and strikes that stay when an account is deleted. They are looked up by
// the user id, and a player who comes back with the same Steam account gets a
// new one: the rows are given the new id, so nothing ends early. Bans from
// the site itself are looked up by SteamID64 (./bans.ts) and need nothing.
import mongoose from "mongoose";

import { GallerySubmitBanModel } from "../models/gallery-submissions";
import { SecretSantaBanModel } from "../models/secret-santa";
import { ShadowBanModel } from "../models/shadow-bans";
import { StrikeModel } from "../models/strikes";
import { TradeBanModel } from "../models/trade-bans";
import { isDuplicateKeyError } from "./errors";

/** The rows of these models carry the SteamID64 next to the user id. */
const keptBans = () => [
	GallerySubmitBanModel.collection,
	SecretSantaBanModel.collection,
	ShadowBanModel.collection,
	StrikeModel.collection,
	TradeBanModel.collection,
];

/**
 * Give every kept ban and strike of `steamId` to the account that has this
 * SteamID64 now.
 * Called at each Steam sign-in and when the game makes an account. Gives back
 * how many rows changed; a second run finds nothing left to change.
 */
export async function returnKeptBans(
	userId: string | mongoose.Types.ObjectId,
	steamId: string
): Promise<number> {
	const owner = new mongoose.Types.ObjectId(String(userId));
	const counts = await Promise.all(
		keptBans().map(async (collection) => {
			const rows = await collection
				.find({ steamId, userId: { $ne: owner } }, { projection: { _id: 1 } })
				.toArray();
			let changed = 0;
			for (const { _id } of rows) {
				try {
					// biome-ignore lint/performance/noAwaitInLoops: rarely more than one row
					const { modifiedCount } = await collection.updateOne(
						{ _id },
						{ $set: { userId: owner } }
					);
					changed += modifiedCount;
				} catch (error) {
					// The new account already has a ban of this kind: that one counts.
					if (!isDuplicateKeyError(error)) {
						throw error;
					}
				}
			}
			return changed;
		})
	);
	return counts.reduce((sum, n) => sum + n, 0);
}
