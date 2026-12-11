import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error of the flair services (no HTTP dependencies, so the services
 * stay unit-testable); the global `onError` renders it.
 */
export class FlairError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(status: FlairError["status"], code: string, message: string) {
		super(status, code, message);
		this.name = "FlairError";
	}
}

export const flairNotFound = (itemId: string) =>
	new FlairError(404, "FLAIR_NOT_FOUND", `No flair item ${itemId}`);

export const flairWrongKind = () =>
	new FlairError(400, "FLAIR_WRONG_KIND", "That item does not go in that slot");

export const flairNotOwned = () =>
	new FlairError(403, "FLAIR_NOT_OWNED", "You do not own this item yet");

export const flairNotForSale = () =>
	new FlairError(
		400,
		"FLAIR_NOT_FOR_SALE",
		"This item is earned, not sold: see how to get it on its tile"
	);

export const flairAlreadyOwned = () =>
	new FlairError(409, "FLAIR_ALREADY_OWNED", "You already own this item");
