import { isUnauthorized, outcomeUncertain } from "@/lib/api-client";
import { formatCreditsFull } from "@/lib/format";
import { countLabel } from "./format";
import type { SafeOutcome } from "./safe-3d/safe-3d";
import type { TryCodeResult } from "./types";

/** What the page says after one try. */
export interface AttemptReport {
	code: number;
	detail: string | null;
	title: string;
	/** Neutral when the code was never checked (the request was refused). */
	tone: "muted" | "success" | "wrong";
}

/** How the safe answers a try (or the last code of a batch). */
export function safeOutcome(result: {
	exploded?: boolean;
	result: TryCodeResult["result"];
}): SafeOutcome {
	if (result.result === "unlocked") {
		return "unlocked";
	}
	return result.exploded ? "exploded" : "locked";
}

/**
 * The server's answer to one try in words. It only says whether the code was
 * right, what the prize is now and the coins left: the lock never tells how
 * close a code was, so neither does this.
 */
export function attemptReport(
	code: number,
	result: TryCodeResult
): AttemptReport {
	if (result.result === "unlocked") {
		return {
			code,
			detail: result.message,
			title: "You opened the safe",
			tone: "success",
		};
	}
	const left = `${countLabel(result.luckycoins, "lucky coin", "lucky coins")} left`;
	if (result.exploded) {
		return {
			code,
			detail: `Wrong code, and the safe blew up. A new one is here. ${left}.`,
			title: "The safe exploded",
			tone: "wrong",
		};
	}
	return {
		code,
		detail: `The prize is now ${formatCreditsFull(result.pot, { unit: true })}. ${left}.`,
		title: "Wrong code",
		tone: "wrong",
	};
}

/** A try without a result: refused, or no answer came and it may have counted. */
export function failedReport(code: number, error: Error): AttemptReport {
	if (isUnauthorized(error)) {
		return {
			code,
			detail: null,
			title: "Sign in to try a code.",
			tone: "muted",
		};
	}
	if (outcomeUncertain(error)) {
		return {
			code,
			detail:
				"Your code may have counted. Look for it under Past codes before you try again.",
			title: "The safe did not answer",
			tone: "muted",
		};
	}
	return { code, detail: null, title: error.message, tone: "muted" };
}
