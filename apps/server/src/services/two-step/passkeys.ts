// Passkeys (WebAuthn, @simplewebauthn/server). A prompt is stored per session
// and used up by its answer, whatever the outcome.
import { getTrustedOrigins } from "@hype/auth";
import {
	PASSKEY_NAME_MAX,
	PASSKEYS_MAX,
	WRONG_CODE,
} from "@hype/contracts/two-step";
import { TwoStepChallengeModel, TwoStepModel } from "@hype/db";
import {
	type AuthenticationResponseJSON,
	generateAuthenticationOptions,
	generateRegistrationOptions,
	type RegistrationResponseJSON,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
} from "@simplewebauthn/server";

import { ENV } from "../../env.server";
import { HttpError } from "../../lib/errors";
import { cleanText } from "../../lib/sanitize";
import { ensureTwoStep, loadTwoStep, SETUP_DONE } from "./store";

type Purpose = "confirm" | "register";

const SITE = "titan.tf";
const CHALLENGE_MS = 5 * 60_000;
/** ES256, EdDSA, RS256: what phones, computers and security keys make. */
const ALGORITHMS = [-7, -8, -257];

const onSite = (host: string) => host === SITE || host.endsWith(`.${SITE}`);

/** The domain passkeys belong to: titan.tf on live, else the web's own host. */
export function relyingParty(env: typeof ENV = ENV): {
	id: string;
	origins: string[];
} {
	const host = new URL(env.BETTER_AUTH_URL).hostname;
	const id = onSite(host) ? SITE : host;
	const origins = getTrustedOrigins(env, { includeNative: false }).filter(
		(origin) => {
			const { hostname } = new URL(origin);
			return hostname === id || hostname.endsWith(`.${id}`);
		}
	);
	return { id, origins };
}

const refused = (message: string) => new HttpError(400, WRONG_CODE, message);

async function keepChallenge(
	who: { sessionId: string; userId: string },
	purpose: Purpose,
	challenge: string,
	now: Date
): Promise<void> {
	await TwoStepChallengeModel.updateOne(
		{ purpose, sessionId: who.sessionId },
		{
			$set: {
				challenge,
				expiresAt: new Date(now.getTime() + CHALLENGE_MS),
				userId: who.userId,
			},
		},
		{ upsert: true }
	);
}

async function takeChallenge(
	who: { sessionId: string; userId: string },
	purpose: Purpose,
	now: Date
): Promise<string> {
	const row = await TwoStepChallengeModel.findOneAndDelete({
		purpose,
		sessionId: who.sessionId,
		userId: who.userId,
	}).lean<{ challenge: string; expiresAt: Date }>();
	if (!row || row.expiresAt <= now) {
		throw refused("The passkey prompt has run out. Try again.");
	}
	return row.challenge;
}

export async function passkeyRegistration(
	who: { sessionId: string; userId: string },
	account: string,
	now = new Date()
) {
	const row = await loadTwoStep(who.userId);
	if ((row?.passkeys.length ?? 0) >= PASSKEYS_MAX) {
		throw new HttpError(
			409,
			"PASSKEY_LIMIT",
			`You can have up to ${PASSKEYS_MAX} passkeys. Remove one first.`
		);
	}
	const options = await generateRegistrationOptions({
		attestationType: "none",
		authenticatorSelection: {
			residentKey: "preferred",
			userVerification: "preferred",
		},
		excludeCredentials: (row?.passkeys ?? []).map((key) => ({
			id: key.credentialId,
			transports: [...key.transports],
		})),
		rpID: relyingParty().id,
		rpName: SITE,
		supportedAlgorithmIDs: ALGORITHMS,
		userDisplayName: account,
		userID: new TextEncoder().encode(who.userId),
		userName: account,
	});
	await keepChallenge(who, "register", options.challenge, now);
	return options;
}

export async function addPasskey(
	who: { sessionId: string; userId: string },
	input: { name: string; response: unknown },
	now = new Date()
): Promise<string> {
	const expectedChallenge = await takeChallenge(who, "register", now);
	const party = relyingParty();
	const result = await verifyRegistrationResponse({
		expectedChallenge,
		expectedOrigin: party.origins,
		expectedRPID: party.id,
		requireUserVerification: false,
		response: input.response as RegistrationResponseJSON,
		supportedAlgorithmIDs: ALGORITHMS,
	}).catch(() => null);
	if (!(result?.verified && result.registrationInfo)) {
		throw refused("This passkey could not be checked. Try again.");
	}
	const { credential, credentialBackedUp } = result.registrationInfo;
	const name =
		cleanText(input.name, PASSKEY_NAME_MAX).replace(/\s+/g, " ").trim() ||
		"Passkey";
	await ensureTwoStep(who.userId);
	const taken = new HttpError(
		409,
		"PASSKEY_TAKEN",
		"This passkey cannot be added: it is in use already, or your list is full."
	);
	try {
		const added = await TwoStepModel.updateOne(
			{
				"passkeys.credentialId": { $ne: credential.id },
				[`passkeys.${PASSKEYS_MAX - 1}`]: { $exists: false },
				userId: who.userId,
			},
			{
				$push: {
					passkeys: {
						backedUp: credentialBackedUp,
						counter: credential.counter,
						createdAt: now,
						credentialId: credential.id,
						lastUsedAt: null,
						name,
						publicKey: Buffer.from(credential.publicKey).toString("base64url"),
						transports: credential.transports ?? [],
					},
				},
				$set: SETUP_DONE,
			}
		);
		if (added.modifiedCount !== 1) {
			throw taken;
		}
	} catch (error) {
		// 11000: another account has this passkey (unique index).
		throw (error as { code?: unknown }).code === 11_000 ? taken : error;
	}
	return name;
}

export async function passkeyPrompt(
	who: { sessionId: string; userId: string },
	now = new Date()
) {
	const row = await loadTwoStep(who.userId);
	if (!row?.passkeys.length) {
		throw new HttpError(409, "NO_PASSKEY", "No passkey is set up");
	}
	const options = await generateAuthenticationOptions({
		allowCredentials: row.passkeys.map((key) => ({
			id: key.credentialId,
			transports: [...key.transports],
		})),
		rpID: relyingParty().id,
		userVerification: "preferred",
	});
	await keepChallenge(who, "confirm", options.challenge, now);
	return options;
}

/** Resolves when one of the account's passkeys answered the prompt. */
export async function checkPasskey(
	who: { sessionId: string; userId: string },
	response: unknown,
	now = new Date()
): Promise<void> {
	const expectedChallenge = await takeChallenge(who, "confirm", now);
	const answer = response as AuthenticationResponseJSON;
	const key = (await loadTwoStep(who.userId))?.passkeys.find(
		(p) => p.credentialId === answer.id
	);
	if (!key) {
		throw refused("This passkey is not on your account.");
	}
	const party = relyingParty();
	const result = await verifyAuthenticationResponse({
		credential: {
			counter: key.counter,
			id: key.credentialId,
			publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64url")),
			transports: [...key.transports],
		},
		expectedChallenge,
		expectedOrigin: party.origins,
		expectedRPID: party.id,
		requireUserVerification: false,
		response: answer,
	}).catch(() => null);
	if (!result?.verified) {
		throw refused("This passkey could not be checked. Try again.");
	}
	// Removed in the meantime: the write finds nothing and the check fails.
	const used = await TwoStepModel.updateOne(
		{ "passkeys._id": key._id, userId: who.userId },
		{
			$set: {
				failures: 0,
				lockedUntil: null,
				"passkeys.$.counter": result.authenticationInfo.newCounter,
				"passkeys.$.lastUsedAt": now,
			},
		}
	);
	if (used.matchedCount !== 1) {
		throw refused("This passkey is not on your account.");
	}
}

/**
 * The name of the removed passkey. Null when there is none with this id, or
 * when `last` is false and the other method was removed at the same moment:
 * only a check made for it removes the last one.
 */
export async function removePasskey(
	userId: string,
	id: string,
	{ last }: { last: boolean }
): Promise<string | null> {
	const other = last
		? {}
		: {
				$or: [
					{ "app.secretEnc": { $exists: true } },
					{ "passkeys.1": { $exists: true } },
				],
			};
	const row = await TwoStepModel.findOneAndUpdate(
		{ ...other, "passkeys._id": id, userId },
		{ $pull: { passkeys: { _id: id } } },
		{ returnDocument: "before" }
	).lean<{ passkeys: { _id: unknown; name: string }[] }>();
	return row?.passkeys.find((key) => String(key._id) === id)?.name ?? null;
}
