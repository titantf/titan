// Every way a read of Steam can fail, as one typed error. It is a
// Tf2TradingError (so the global onError renders hype's one error body with
// the trading board's codes, and a wait gets a Retry-After header) plus
// `failure`, which callers switch on. Messages are fixed text written here:
// no Steam URL, API key or upstream error text ever reaches them, and no
// error keeps a fetch error as its cause.

import { Tf2TradingError } from "../trading/errors";

export const TF2_STEAM_FAILURES = [
	/** Steam answered that the backpack is private. */
	"private",
	/** No Steam account has this id or profile name. */
	"unknown_player",
	/** Steam, or the site's own call budget, is limiting requests; see retryAt. */
	"rate_limited",
	/** Steam did not answer, or answered with something unreadable; see retryAt. */
	"unavailable",
	/** The server has no Steam Web API key, or Steam refused it. */
	"not_configured",
] as const;
export type Tf2SteamFailure = (typeof TF2_STEAM_FAILURES)[number];

/** A failed Steam read. `retryAt` is set for rate_limited and unavailable. */
export class Tf2SteamError extends Tf2TradingError {
	readonly failure: Tf2SteamFailure;

	constructor(failure: Tf2SteamFailure, message: string, retryAt?: Date) {
		const options = retryAt ? { retryAt } : {};
		switch (failure) {
			case "private":
				super(409, "INVENTORY_PRIVATE", message, options);
				break;
			case "unknown_player":
				super(404, "NOT_FOUND", message, options);
				break;
			case "rate_limited":
				super(503, "STEAM_RATE_LIMITED", message, options);
				break;
			case "not_configured":
				super(503, "STEAM_NOT_CONFIGURED", message, options);
				break;
			default:
				super(502, "STEAM_UNAVAILABLE", message, options);
		}
		this.name = "Tf2SteamError";
		this.failure = failure;
	}
}

export function isTf2SteamError(error: unknown): error is Tf2SteamError {
	return error instanceof Tf2SteamError;
}

/** Failures where an older read of the same player is still worth showing. */
export function isTransientSteamFailure(error: unknown): boolean {
	return (
		isTf2SteamError(error) &&
		(error.failure === "rate_limited" || error.failure === "unavailable")
	);
}

export const backpackPrivate = () =>
	new Tf2SteamError(
		"private",
		"This Steam backpack is private; set the inventory to public in Steam's privacy settings"
	);

export const unknownPlayer = (message = "No Steam account has this id") =>
	new Tf2SteamError("unknown_player", message);

export const steamRateLimited = (retryAt: Date) =>
	new Tf2SteamError(
		"rate_limited",
		"Steam is limiting backpack requests; try again shortly",
		retryAt
	);

export const steamUnavailable = (message: string, retryAt: Date) =>
	new Tf2SteamError("unavailable", message, retryAt);

export const steamNotConfigured = (
	message = "Steam reads are not set up on this server"
) => new Tf2SteamError("not_configured", message);

/** 403 for a signed-in account that has no linked Steam account. */
export const steamAccountRequired = () =>
	new Tf2TradingError(
		403,
		"STEAM_ACCOUNT_REQUIRED",
		"Link a Steam account to read your TF2 loadout"
	);
