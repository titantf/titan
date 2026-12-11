import { DomainError } from "@hype/contracts/errors";

type TradebotStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503;

/** Domain error of the tradebot services (rendered by the global `onError`). */
export class TradebotError extends DomainError {
	declare readonly status: TradebotStatus;
	constructor(
		status: TradebotStatus,
		code: string,
		message: string,
		options: { cause?: unknown; details?: unknown } = {}
	) {
		super(status, code, message, options.details, { cause: options.cause });
		this.name = "TradebotError";
	}
}

/** TradebotError that keeps the caught error as `cause`. */
export const wrapError = (
	cause: unknown,
	status: TradebotStatus,
	code: string,
	message: string
): TradebotError => new TradebotError(status, code, message, { cause });
