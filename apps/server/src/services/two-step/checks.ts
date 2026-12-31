// Checking a typed code: the authenticator app and the recovery codes. Every
// try is counted before the code is looked at, so guesses sent at the same
// moment cannot slip past the limit; a right code clears the count. A code
// that worked never works twice.
import {
	RECOVERY_CODE_HALF,
	TWO_STEP_LOCKED,
	WRONG_CODE,
} from "@hype/contracts/two-step";
import { TwoStepModel } from "@hype/db";

import { ENV } from "../../env.server";
import { HttpError } from "../../lib/errors";
import { cleanRecoveryCode, hashRecoveryCode, openSecret } from "./secrets";
import { loadTwoStep, type StoredTwoStep } from "./store";
import { matchTotp } from "./totp";

/** Wrong codes in a row before the account's codes pause. */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;

const SPACES = /\s+/g;
const APP_CODE = /^\d{6}$/;

const RIGHT = { failures: 0, lockedUntil: null } as const;

export const wrongCode = (message = "That code is not right. Try again.") =>
	new HttpError(400, WRONG_CODE, message);

/** Codes are paused: says how long is left, not the whole pause. */
const locked = (until: Date, now: Date) => {
	const left = Math.ceil((until.getTime() - now.getTime()) / 60_000);
	return new HttpError(
		429,
		TWO_STEP_LOCKED,
		`Too many wrong codes. Try again in ${left} ${left === 1 ? "minute" : "minutes"}, or use a passkey.`,
		{ lockedUntil: until.toISOString() }
	);
};

/** Count this try; 429 while the codes are paused. True on the last one. */
async function countTry(userId: string, now: Date): Promise<boolean> {
	const until = new Date(now.getTime() + LOCK_MINUTES * 60_000);
	const before = { $ifNull: ["$failures", 0] };
	const row = await TwoStepModel.findOneAndUpdate(
		{ $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }], userId },
		[
			{
				$set: {
					// A pause that ran out starts a new count.
					failures: {
						$cond: [
							{ $eq: [{ $ifNull: ["$lockedUntil", null] }, null] },
							{ $add: [before, 1] },
							1,
						],
					},
				},
			},
			{
				$set: {
					lockedUntil: {
						$cond: [{ $gte: ["$failures", MAX_FAILURES] }, until, null],
					},
				},
			},
		],
		{ returnDocument: "after", updatePipeline: true }
	).lean<StoredTwoStep>();
	if (row) {
		return row.lockedUntil !== null;
	}
	const current = await loadTwoStep(userId);
	throw current?.lockedUntil ? locked(current.lockedUntil, now) : wrongCode();
}

async function acceptAppCode(
	row: StoredTwoStep,
	userId: string,
	typed: string,
	now: Date
): Promise<boolean> {
	const code = typed.replace(SPACES, "");
	if (!(row.app && APP_CODE.test(code))) {
		return false;
	}
	const secret = openSecret(row.app.secretEnc, userId, ENV.BETTER_AUTH_SECRET);
	const step = matchTotp(secret, code, now.getTime());
	if (step === null) {
		return false;
	}
	// The step must be newer than the last accepted one, decided by the write.
	const used = await TwoStepModel.updateOne(
		{
			"app.lastStep": { $lt: step },
			"app.secretEnc": row.app.secretEnc,
			userId,
		},
		{ $set: { ...RIGHT, "app.lastStep": step } }
	);
	return used.modifiedCount === 1;
}

async function acceptRecoveryCode(
	userId: string,
	typed: string,
	now: Date
): Promise<boolean> {
	if (cleanRecoveryCode(typed).length !== RECOVERY_CODE_HALF * 2) {
		return false;
	}
	const hash = hashRecoveryCode(typed, userId, ENV.BETTER_AUTH_SECRET);
	const used = await TwoStepModel.updateOne(
		{ recoveryCodes: { $elemMatch: { hash, usedAt: null } }, userId },
		{ $set: { ...RIGHT, "recoveryCodes.$.usedAt": now } }
	);
	return used.modifiedCount === 1;
}

/** Raised for a wrong code, so the route can write it to the staff log. */
export class WrongTwoStepCode extends HttpError {
	/** This try was the one that paused the codes. */
	readonly paused: boolean;
	constructor(paused: boolean) {
		super(
			400,
			WRONG_CODE,
			paused
				? `That code is not right. Codes are paused for ${LOCK_MINUTES} minutes.`
				: "That code is not right. Try again."
		);
		this.name = "WrongTwoStepCode";
		this.paused = paused;
	}
}

/** Resolves when `typed` is right; throws when it is wrong or paused. */
export async function checkCode(
	userId: string,
	kind: "app" | "recovery",
	typed: string,
	now = new Date()
): Promise<void> {
	const last = await countTry(userId, now);
	const row = await loadTwoStep(userId);
	const right =
		row &&
		(kind === "app"
			? await acceptAppCode(row, userId, typed, now)
			: await acceptRecoveryCode(userId, typed, now));
	if (!right) {
		throw new WrongTwoStepCode(last);
	}
}
