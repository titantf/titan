import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error of the Wardrobe services (no HTTP dependencies, so the
 * services stay unit-testable); the global `onError` renders it.
 */
export class WardrobeError extends DomainError {
	declare readonly status: 404 | 409;
	constructor(status: WardrobeError["status"], code: string, message: string) {
		super(status, code, message);
		this.name = "WardrobeError";
	}
}

export const itemNotFound = (itemId: string) =>
	new WardrobeError(404, "ITEM_NOT_FOUND", `No wardrobe item ${itemId}`);

export const alreadyOwned = () =>
	new WardrobeError(409, "ALREADY_OWNED", "You already own this item");
