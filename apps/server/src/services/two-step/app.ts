// Setting up an authenticator app: a new key is kept aside until a code from
// the app proves it works, then it replaces the old one.
import type { AppSetup } from "@hype/contracts/two-step";
import { TwoStepModel } from "@hype/db";
import { encode } from "uqr";

import { ENV } from "../../env.server";
import { HttpError } from "../../lib/errors";
import { wrongCode } from "./checks";
import { openSecret, sealSecret } from "./secrets";
import { ensureTwoStep, loadTwoStep, SETUP_DONE } from "./store";
import { matchTotp, newTotpSecret, totpKey, totpUri } from "./totp";

const ISSUER = "titan.tf";
/** A started setup waits this long for its first code. */
const SETUP_MINUTES = 15;
const SPACES = /\s+/g;

/** A new key and its QR code. Nothing changes until `finishApp`. */
export async function startApp(
	userId: string,
	account: string,
	now = new Date()
): Promise<AppSetup> {
	const secret = newTotpSecret();
	await ensureTwoStep(userId);
	await TwoStepModel.updateOne(
		{ userId },
		{
			$set: {
				pendingApp: {
					createdAt: now,
					secretEnc: sealSecret(secret, userId, ENV.BETTER_AUTH_SECRET),
				},
			},
		}
	);
	const uri = totpUri(secret, { account, issuer: ISSUER });
	const { data, size } = encode(uri, { border: 0, ecc: "M" });
	return {
		key: totpKey(secret),
		qr: {
			rows: data.map((row) => row.map((dark) => (dark ? "1" : "0")).join("")),
			size,
		},
		uri,
	};
}

/** The first right code switches the app on. */
export async function finishApp(
	userId: string,
	typed: string,
	now = new Date()
): Promise<void> {
	const pending = (await loadTwoStep(userId))?.pendingApp;
	if (
		!pending ||
		now.getTime() - pending.createdAt.getTime() > SETUP_MINUTES * 60_000
	) {
		throw new HttpError(
			409,
			"SETUP_EXPIRED",
			"This setup has run out. Start again to get a new QR code."
		);
	}
	const secret = openSecret(pending.secretEnc, userId, ENV.BETTER_AUTH_SECRET);
	const step = matchTotp(secret, typed.replace(SPACES, ""), now.getTime());
	if (step === null) {
		throw wrongCode(
			"That code is not right. Check that your phone's clock is set automatically."
		);
	}
	const done = await TwoStepModel.updateOne(
		{ "pendingApp.secretEnc": pending.secretEnc, userId },
		{
			$set: {
				...SETUP_DONE,
				app: { enabledAt: now, lastStep: step, secretEnc: pending.secretEnc },
				pendingApp: null,
			},
		}
	);
	if (done.modifiedCount !== 1) {
		throw wrongCode("This setup was replaced by a newer one. Start again.");
	}
}

/**
 * False when there was none, or when `last` is false and the other method was
 * removed at the same moment: only a check made for it removes the last one.
 */
export async function removeApp(
	userId: string,
	{ last }: { last: boolean }
): Promise<boolean> {
	const other = last ? {} : { "passkeys.0": { $exists: true } };
	const result = await TwoStepModel.updateOne(
		{ ...other, "app.secretEnc": { $exists: true }, userId },
		{ $set: { app: null, pendingApp: null } }
	);
	return result.modifiedCount === 1;
}
