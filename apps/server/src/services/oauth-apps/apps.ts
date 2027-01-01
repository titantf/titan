// The apps players register for Login with Titan and the public API (#539).
// One row per app in Better Auth's `oauthClient` collection: its OAuth
// provider reads the same rows for the protocol itself
// (packages/auth/src/plugins/login-with-titan.ts).
//
// Every write names the owner in its filter, so an app of somebody else is
// "not found". The secret leaves this file once, in the answer that made it.
import { createHash, randomBytes } from "node:crypto";

import {
	API_SCOPE,
	CLIENT_SECRET_PREFIX,
	LOGIN_SCOPES,
} from "@hype/auth/plugins/login-with-titan";
import { DomainError } from "@hype/contracts/errors";
import { guildLookKey } from "@hype/contracts/guild-keys";
import type {
	OauthApp,
	OauthAppCreate,
	OauthAppList,
	OauthAppSecret,
	OauthAppUpdate,
} from "@hype/contracts/oauth-apps";
import { OAUTH_APPS_MAX } from "@hype/contracts/oauth-apps-limits";
import { findBlockedWord } from "@hype/contracts/text-blocklist";
import {
	mongoose,
	OauthAccessTokenModel,
	type OauthClientDoc,
	OauthClientModel,
	OauthConsentModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { log } from "evlog";

/** Words that would pass an app off as titan.tf itself. */
const OFFICIAL_WORDS = ["titantf", "official"];
const NOT_LETTERS_RE = /[^\p{L}\p{N}]/gu;

/** What a name reads as: look-alike letters made one, and nothing between them. */
const readsAs = (name: string) =>
	guildLookKey(name).replace(NOT_LETTERS_RE, "");

function looksOfficial(name: string): boolean {
	const read = readsAs(name);
	return OFFICIAL_WORDS.some((word) => read.includes(readsAs(word)));
}

export const appNotFound = () =>
	new DomainError(404, "APP_NOT_FOUND", "App not found");

const tooManyApps = () =>
	new DomainError(
		409,
		"TOO_MANY_APPS",
		`You can have ${OAUTH_APPS_MAX} apps. Delete one first.`
	);

function assertNameAllowed(name: string) {
	if (findBlockedWord(name) || looksOfficial(name)) {
		throw new DomainError(
			400,
			"NAME_NOT_ALLOWED",
			"Pick another name. It can't hold blocked words or look like an app made by Titan."
		);
	}
}

/** The provider's own hash of a shown-once value: of the part after its prefix. */
export const hashOfSecret = (unprefixed: string): string =>
	createHash("sha256").update(unprefixed).digest("base64url");

function newSecret() {
	const value = randomBytes(32).toString("base64url");
	return {
		clientSecret: `${CLIENT_SECRET_PREFIX}${value}`,
		hash: hashOfSecret(value),
	};
}

const userIdOf = (userId: string) => new mongoose.Types.ObjectId(userId);

const toApp = (doc: OauthClientDoc, players: number): OauthApp => ({
	clientId: doc.clientId,
	createdAt: doc.createdAt.toISOString(),
	disabled: doc.disabled,
	name: doc.name,
	players,
	redirectUris: [...doc.redirectUris],
	website: doc.uri ?? "",
});

/** Players who share with each app now. */
async function playersOf(clientIds: string[]): Promise<Map<string, number>> {
	const rows = await OauthConsentModel.aggregate<{
		_id: string;
		players: number;
	}>([
		{ $match: { clientId: { $in: clientIds } } },
		{ $group: { _id: { clientId: "$clientId", userId: "$userId" } } },
		{ $group: { _id: "$_id.clientId", players: { $sum: 1 } } },
	]);
	return new Map(rows.map((row) => [row._id, row.players]));
}

async function withPlayers(doc: OauthClientDoc): Promise<OauthApp> {
	const players = await playersOf([doc.clientId]);
	return toApp(doc, players.get(doc.clientId) ?? 0);
}

export async function listApps(userId: string): Promise<OauthAppList> {
	const docs = await OauthClientModel.find({ userId })
		.sort({ _id: 1 })
		.lean<OauthClientDoc[]>();
	const players = await playersOf(docs.map((doc) => doc.clientId));
	return {
		apps: docs.map((doc) => toApp(doc, players.get(doc.clientId) ?? 0)),
		max: OAUTH_APPS_MAX,
	};
}

export async function createApp(
	userId: string,
	input: OauthAppCreate
): Promise<OauthAppSecret> {
	assertNameAllowed(input.name);
	if ((await OauthClientModel.countDocuments({ userId })) >= OAUTH_APPS_MAX) {
		throw tooManyApps();
	}
	const { clientSecret, hash } = newSecret();
	const created = await OauthClientModel.create({
		applicationType: "web",
		clientCredentialsScopes: [API_SCOPE],
		clientId: `titan_${randomBytes(16).toString("hex")}`,
		clientSecret: hash,
		grantTypes: ["authorization_code", "client_credentials"],
		name: input.name,
		redirectUris: input.redirectUris,
		requirePKCE: true,
		responseTypes: ["code"],
		scopes: [...LOGIN_SCOPES],
		tokenEndpointAuthMethod: "client_secret_basic",
		uri: input.website,
		userId: userIdOf(userId),
	});
	// Requests at the same time all passed the count above. Each counts again
	// with its own row in, so whichever came last always steps back.
	if ((await OauthClientModel.countDocuments({ userId })) > OAUTH_APPS_MAX) {
		await OauthClientModel.deleteOne({ _id: created._id });
		throw tooManyApps();
	}
	log.info({
		action: "oauth_app.created",
		clientId: created.clientId,
		userId,
	});
	return {
		app: toApp(created.toObject() as OauthClientDoc, 0),
		clientSecret,
	};
}

export async function updateApp(
	userId: string,
	clientId: string,
	input: OauthAppUpdate
): Promise<OauthApp> {
	if (input.name !== undefined) {
		assertNameAllowed(input.name);
	}
	const { website, ...rest } = input;
	const doc = await OauthClientModel.findOneAndUpdate(
		{ clientId, userId },
		{
			$set: {
				...rest,
				...(website === undefined ? {} : { uri: website }),
				updatedAt: new Date(),
			},
		},
		{ returnDocument: "after" }
	).lean<OauthClientDoc>();
	if (!doc) {
		throw appNotFound();
	}
	log.info({
		action: "oauth_app.updated",
		clientId,
		fields: Object.keys(input),
		userId,
	});
	return await withPlayers(doc);
}

/** A new secret; the old one and every token it made stop at once. */
export async function rotateSecret(
	userId: string,
	clientId: string
): Promise<OauthAppSecret> {
	const { clientSecret, hash } = newSecret();
	const doc = await withTransaction(async (session) => {
		const updated = await OauthClientModel.findOneAndUpdate(
			{ clientId, userId },
			{ $set: { clientSecret: hash, updatedAt: new Date() } },
			{ returnDocument: "after", session }
		).lean<OauthClientDoc>();
		if (!updated) {
			throw appNotFound();
		}
		await OauthAccessTokenModel.deleteMany({ clientId }, { session });
		return updated;
	});
	log.info({ action: "oauth_app.secret_rotated", clientId, userId });
	return { app: await withPlayers(doc), clientSecret };
}

/**
 * Close an owner's apps to whoever knows their secrets, for an account that
 * somebody else got into: no secret, sign-in address or token works any more.
 * The owner opens each again with a new secret and its addresses.
 */
export async function closeAppsOf(
	userId: mongoose.Types.ObjectId,
	now: Date,
	session: mongoose.ClientSession
): Promise<void> {
	const apps = await OauthClientModel.find({ userId }, { clientId: 1 })
		.session(session)
		.lean<{ clientId: string }[]>();
	if (apps.length === 0) {
		return;
	}
	await OauthClientModel.updateMany(
		{ userId },
		{
			$set: {
				// The hash of a value that nobody has seen.
				clientSecret: newSecret().hash,
				redirectUris: [],
				updatedAt: now,
			},
		},
		{ session }
	);
	await OauthAccessTokenModel.deleteMany(
		{ clientId: { $in: apps.map((app) => app.clientId) } },
		{ session }
	);
}

/** The app, its tokens and every player's consent, together. */
export async function deleteApp(
	userId: string,
	clientId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const { deletedCount } = await OauthClientModel.deleteOne(
			{ clientId, userId },
			{ session }
		);
		if (deletedCount === 0) {
			throw appNotFound();
		}
		await OauthConsentModel.deleteMany({ clientId }, { session });
		await OauthAccessTokenModel.deleteMany({ clientId }, { session });
	});
	log.info({ action: "oauth_app.deleted", clientId, userId });
}

/**
 * Delete every app of an account that is being erased, with what other
 * players share with them, as `deleteApp` does for one. Answers how many.
 */
export function eraseAppsOf(userId: mongoose.Types.ObjectId): Promise<number> {
	return withTransaction(async (session) => {
		const apps = await OauthClientModel.find({ userId }, { clientId: 1 })
			.session(session)
			.lean<{ clientId: string }[]>();
		if (apps.length === 0) {
			return 0;
		}
		const ofApps = { clientId: { $in: apps.map((app) => app.clientId) } };
		await OauthConsentModel.deleteMany(ofApps, { session });
		await OauthAccessTokenModel.deleteMany(ofApps, { session });
		const { deletedCount } = await OauthClientModel.deleteMany(ofApps, {
			session,
		});
		return deletedCount;
	});
}
