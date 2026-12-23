// The code by email before a first second step (#484). A Steam account that
// somebody took over is not enough to open staff tools: when the account has a
// confirmed email, its first method also needs the one-time code sent there.
// The code works once, for `SETUP_EMAIL_MINUTES`, only in the session that asked for
// it, and is stored as a keyed hash.
import {
	SETUP_EMAIL_MINUTES,
	SETUP_EMAIL_OPEN_MINUTES,
	SETUP_EMAIL_RESEND_SECONDS,
	type SetupEmail,
	type SetupEmailState,
} from "@hype/contracts/two-step";
import { TwoStepModel } from "@hype/db";

import { ENV } from "../../env.server";
import { HttpError } from "../../lib/errors";
import { emailSendingEnabled } from "../email/config";
import { deliveryAddress, enqueueEmail } from "../email/outbox";
import { hashSetupCode, newTypedCode } from "./secrets";
import { ensureTwoStep, hasMethod, type StoredTwoStep } from "./store";

const MINUTE_MS = 60_000;
const RESEND_MS = SETUP_EMAIL_RESEND_SECONDS * 1000;

interface Who {
	sessionId: string;
	userId: string;
}

/** "a•••@mail.example": enough to know which inbox to open. */
export function hiddenAddress(address: string): string {
	const at = address.lastIndexOf("@");
	return `${address.slice(0, 1)}•••${address.slice(at)}`;
}

function stateOf(
	who: Who,
	row: StoredTwoStep | null,
	now: Date
): SetupEmailState {
	const sent = row?.setupEmail;
	if (sent?.sessionId !== who.sessionId) {
		return "needed";
	}
	if (sent.passedUntil && sent.passedUntil > now) {
		return "done";
	}
	return sent.codeHash && sent.expiresAt > now ? "sent" : "needed";
}

/**
 * Where this session stands with the code, or null when none is needed: a
 * method is set up already, the account has no confirmed email, mail is
 * switched off, or the server script gave a way round a lost mailbox.
 */
export async function setupEmailOf(
	who: Who,
	row: StoredTwoStep | null,
	now = new Date()
): Promise<SetupEmail | null> {
	const skipped = row?.noEmailUntil ? row.noEmailUntil > now : false;
	if (hasMethod(row) || skipped || !emailSendingEnabled()) {
		return null;
	}
	const to = await deliveryAddress(who.userId);
	if (!to.ok) {
		return null;
	}
	const again = row?.setupEmail
		? new Date(row.setupEmail.sentAt.getTime() + RESEND_MS)
		: null;
	return {
		address: hiddenAddress(to.address),
		canSendAt: again && again > now ? again.toISOString() : null,
		state: stateOf(who, row, now),
	};
}

/** Send a new code to the account's confirmed email; the last one stops working. */
export async function sendSetupEmail(
	who: Who,
	now = new Date()
): Promise<void> {
	const code = newTypedCode();
	const codeHash = hashSetupCode(code, who, ENV.BETTER_AUTH_SECRET);
	await ensureTwoStep(who.userId);
	// One mail at a time, however many requests come in together.
	const claimed = await TwoStepModel.updateOne(
		{
			$or: [
				{ setupEmail: null },
				{ "setupEmail.sentAt": { $lte: new Date(now.getTime() - RESEND_MS) } },
			],
			userId: who.userId,
		},
		{
			$set: {
				setupEmail: {
					codeHash,
					expiresAt: new Date(now.getTime() + SETUP_EMAIL_MINUTES * MINUTE_MS),
					passedUntil: null,
					sentAt: now,
					sessionId: who.sessionId,
				},
			},
		}
	);
	if (claimed.modifiedCount !== 1) {
		throw new HttpError(
			429,
			"CODE_RECENT",
			"A code was just sent. Wait two minutes before you ask for a new one."
		);
	}
	const result = await enqueueEmail({
		data: { code, expiresInMinutes: SETUP_EMAIL_MINUTES },
		idempotencyKey: `two-step-setup:${who.userId}:${codeHash.slice(0, 16)}`,
		kind: "two-step-setup",
		userId: who.userId,
	});
	if (result.status === "skipped") {
		await TwoStepModel.updateOne(
			{ "setupEmail.codeHash": codeHash, userId: who.userId },
			{ $set: { setupEmail: null } }
		);
		throw new HttpError(
			503,
			"EMAIL_DISABLED",
			"The email could not be sent. Try again in a moment."
		);
	}
}

/** The code from the mail: used up at once, then this session may set up. */
export async function passSetupEmail(
	who: Who,
	typed: string,
	now = new Date()
): Promise<void> {
	const used = await TwoStepModel.updateOne(
		{
			"setupEmail.codeHash": hashSetupCode(typed, who, ENV.BETTER_AUTH_SECRET),
			"setupEmail.expiresAt": { $gt: now },
			"setupEmail.sessionId": who.sessionId,
			userId: who.userId,
		},
		{
			$set: {
				"setupEmail.codeHash": null,
				"setupEmail.passedUntil": new Date(
					now.getTime() + SETUP_EMAIL_OPEN_MINUTES * MINUTE_MS
				),
			},
		}
	);
	if (used.modifiedCount !== 1) {
		throw new HttpError(
			400,
			"WRONG_CODE",
			"This code does not work here. It works once, for 15 minutes, on the device that asked for it."
		);
	}
}
