// The medals a player was given (#769). A medal is never taken back
// (./items.ts), so one that was given stays earned on the medal page, the
// profile and the pinned badges (#5792), also when what earned it is over (a
// battle pass that ended) or went down (a collector level after a trade).
import { MEDAL_ITEMS, medalItemDef } from "@hype/contracts/medal-items";
import { MedalGrantModel, mongoose } from "@hype/db";

/** The medal ids `userId` has been given. */
export async function grantedMedalIds(
	userId: string | mongoose.Types.ObjectId
): Promise<Set<string>> {
	const id =
		typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId;
	const rows = await MedalGrantModel.find({ userId: id }, { medal: 1 }).lean<
		{ medal: string }[]
	>();
	return new Set(rows.map((row) => row.medal));
}

/** The same as the medal progress names them: in the collection's order. */
export async function grantedList(
	userId: string | mongoose.Types.ObjectId
): Promise<string[]> {
	const given = await grantedMedalIds(userId);
	return MEDAL_ITEMS.filter((m) => given.has(m.id)).map((m) => m.id);
}

const CARD_COLLECTOR = "collector-cards-";

/**
 * What of `granted` anyone may see on the profile. The contributor medals
 * follow the GitHub link the profile shows (#489), and the card collector
 * medals of a private inventory stay hidden, as the card level is: those
 * medals show only as far as the live numbers in the same answer earn them.
 */
export function publicGranted(
	granted: readonly string[],
	privateInventory: boolean
): string[] {
	return granted.filter(
		(id) =>
			medalItemDef(id)?.family !== "contributor" &&
			!(privateInventory && id.startsWith(CARD_COLLECTOR))
	);
}
