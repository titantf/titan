import { DomainError } from "@hype/contracts/errors";

/** An item reward that cannot be offered (the message is shown to the author). */
export class ItemRewardError extends DomainError {
	constructor(status: 400 | 404 | 409, code: string, message: string) {
		super(status, code, message);
		this.name = "ItemRewardError";
	}
}

/** Documented error codes of the routes (describe({ errors })). */
export const ITEM_REWARD_ERRORS = {
	notTradable: { code: "REWARD_ITEM_NOT_TRADABLE", status: 409 },
	short: { code: "REWARD_ITEMS_SHORT", status: 409 },
} as const;
