// What the code prompt shows for a refused code, and the waiting times it
// names. Pure: the prompt passes in the failure and the clock.
import type { VerifyFailure } from "./types";

/** Days between a "lost my phone" request and the removal (see HANDOFF). */
export const RECOVERY_WAIT_DAYS = 7;
/** A device is remembered for this long (better-auth `trustDeviceMaxAge`). */
export const REMEMBER_DAYS = 30;
/** Tries left are named from this number down, not before. */
const NAME_TRIES_FROM = 3;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export type PromptStage =
	/** The boxes are shown (with or without an error line). */
	| "entry"
	/** Too many wrong codes: no entry until the lock ends. */
	| "locked"
	/** The sign-in step ran out (time or tries): start again with Steam. */
	| "expired";

export function promptStage(
	failure: VerifyFailure | null,
	now: number
): PromptStage {
	if (!failure) {
		return "entry";
	}
	if (failure.code === "ACCOUNT_TEMPORARILY_LOCKED") {
		const until = failure.lockedUntil
			? new Date(failure.lockedUntil).getTime()
			: Number.NaN;
		// No end time from the server: stay locked, the player tries later.
		return Number.isNaN(until) || until > now ? "locked" : "entry";
	}
	if (
		failure.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" ||
		failure.code === "INVALID_TWO_FACTOR_COOKIE"
	) {
		return "expired";
	}
	return "entry";
}

/** " 2 tries left." once few are left, "" before that or when unknown. */
export function triesLeftNote(triesLeft: number | undefined): string {
	if (triesLeft === undefined || triesLeft > NAME_TRIES_FROM || triesLeft < 1) {
		return "";
	}
	return triesLeft === 1 ? " 1 try left." : ` ${triesLeft} tries left.`;
}

/** The error line under the boxes, or null when there is nothing to say. */
export function failureMessage(failure: VerifyFailure | null): string | null {
	if (failure?.code === "INVALID_CODE") {
		return `That code is not right. Wait for the app to show a new one, then type it.${triesLeftNote(failure.triesLeft)}`;
	}
	if (failure?.code === "INVALID_BACKUP_CODE") {
		return `That backup code is not right, or it was used before.${triesLeftNote(failure.triesLeft)}`;
	}
	return null;
}

/** "14 minutes", "1 minute", "less than a minute", or "a few minutes". */
export function lockWait(lockedUntil: string | undefined, now: number): string {
	const until = lockedUntil ? new Date(lockedUntil).getTime() : Number.NaN;
	if (Number.isNaN(until)) {
		return "a few minutes";
	}
	const minutes = Math.ceil((until - now) / MINUTE_MS);
	if (minutes <= 0) {
		return "less than a minute";
	}
	return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/** Whole days until a recovery request removes two-step verification. */
export function recoveryDaysLeft(removesAt: string, now: number): number {
	const left = new Date(removesAt).getTime() - now;
	return Number.isNaN(left) ? 0 : Math.max(0, Math.ceil(left / DAY_MS));
}

/** When a request made at `now` would remove it (ISO). */
export const recoveryRemovesAt = (now: number): string =>
	new Date(now + RECOVERY_WAIT_DAYS * DAY_MS).toISOString();
