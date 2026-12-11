import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error thrown by the inventory services. Routes translate it into an
 * HttpError (the services stay free of Hono/env imports so they are testable
 * and callable from other packages and jobs).
 */
export class InventoryError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(status: InventoryError["status"], code: string, message: string) {
		super(status, code, message);
		this.name = "InventoryError";
	}
}

export const itemNotFound = () =>
	new InventoryError(
		404,
		"ITEM_NOT_FOUND",
		"You do not own this item or it no longer exists."
	);
