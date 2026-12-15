"use client";

import { ADULT_REQUIRED_CODE, isMinor } from "@hype/contracts/age";

import { ApiError } from "@/lib/api-client";

/** Thrown when the player closed the 18+ question without confirming. */
export class AdultGateClosed extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "AdultGateClosed";
	}
}

export const isAdultGateClosed = (error: unknown): boolean =>
	error instanceof AdultGateClosed;

const needsAdult = (error: unknown) =>
	error instanceof ApiError && error.code === ADULT_REQUIRED_CODE;

/**
 * Runs a card checkout request; when the API asks for the 18+ answer
 * (403 ADULT_CONFIRMATION_REQUIRED), asks it once (a lazy dialog) and runs
 * the request again. "Under 18" reloads the page, which then hides the card
 * payments; closing the question throws `AdultGateClosed` (no toast).
 */
export async function withAdultCheck<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (!needsAdult(error)) {
			throw error;
		}
		const { askAdult } = await import("./adult-dialog");
		const age = await askAdult();
		if (age && isMinor(age.bracket)) {
			window.location.reload();
		}
		if (age?.bracket !== "18plus") {
			throw new AdultGateClosed("Confirm you are 18 or older to continue", {
				cause: error,
			});
		}
		return run();
	}
}
