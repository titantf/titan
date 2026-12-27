// Signs of life of a party's members (titantf/titan#2202). The game's session
// events call this too, so it needs the model alone.
import { type mongoose, PartyModel } from "@hype/db";

/** Nobody heard of for this long: the database clears the party. */
const KEPT_MS = 6 * 60 * 60_000;
/** An open page asks every few seconds; the party notes it this often. */
const SEEN_EVERY_MS = 15_000;

export const keptUntil = (now: Date) => new Date(now.getTime() + KEPT_MS);

/** A member's page is open, or they joined or left a server. */
export async function noteSeen(
	who: { steamId: string } | { userId: mongoose.Types.ObjectId },
	now: Date
): Promise<void> {
	await PartyModel.updateOne(
		{
			members: {
				$elemMatch: {
					...who,
					seenAt: { $lt: new Date(now.getTime() - SEEN_EVERY_MS) },
				},
			},
		},
		{ $set: { expiresAt: keptUntil(now), "members.$.seenAt": now } }
	);
}
