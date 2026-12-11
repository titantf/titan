import { DomainError } from "@hype/contracts/errors";

/** Domain error thrown by coinflip/jackpot services; routes map it to HttpError. */
export class CoinflipError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		code: string,
		message: string,
		status: 400 | 403 | 404 | 409 = 400
	) {
		super(status, code, message);
		this.name = "CoinflipError";
	}
}
