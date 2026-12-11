// Items delivered for a real-money order (EXP packs). A thin wrapper so the
// grant names its cause for the item history: bought, with the Polar order
// as the reference.
import { grantItems } from "../inventory";
import type { ClientSession, ObjectId } from "./types";

export function grantPaid(
	order: { id?: string | null },
	owner: { steamId: string; userId: ObjectId | string },
	itemId: ObjectId | string,
	quantity: number,
	session: ClientSession
): Promise<ObjectId[]> {
	return grantItems(owner, itemId, quantity, session, {
		cause: {
			origin: "shop",
			...(order.id ? { ref: { id: order.id, type: "PolarOrder" } } : {}),
		},
	});
}
