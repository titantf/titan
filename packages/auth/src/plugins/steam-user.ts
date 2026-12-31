// The Steam callback's find-or-create of the hype user behind a verified
// SteamID64 (plugins/steam.ts `complete`), and the persona name + avatar
// read for it. Runs only after Steam confirmed the assertion.
import type { GenericEndpointContext } from "@better-auth/core";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { User } from "better-auth";

import type { SteamPlayerSummary } from "./steam";

export type SteamUser = User & Record<string, unknown>;

/** Persona name + avatar from the Steam Web API; null on any failure. */
export async function fetchPlayerSummary(
	apiKey: string,
	steamId: string,
	doFetch: typeof fetch
): Promise<SteamPlayerSummary | null> {
	try {
		const url = new URL(
			"https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/"
		);
		url.searchParams.set("key", apiKey);
		url.searchParams.set("steamids", steamId);
		const res = await doFetch(url, { signal: AbortSignal.timeout(8000) });
		if (!res.ok) {
			return null;
		}
		const json = (await res.json()) as {
			response?: { players?: SteamPlayerSummary[] };
		};
		return json.response?.players?.find((p) => p.steamid === steamId) ?? null;
	} catch {
		return null;
	}
}

export interface SteamUserResult {
	/**
	 * This sign-in created the player's `steam` account row: their first
	 * sign-in on hype. The row is unique per SteamID (account index
	 * `accountId + providerId`), so of any number of concurrent callbacks for
	 * one SteamID at most one ever sees `true`. True for a brand-new player and
	 * for one first seen on a game server (user row, no account row yet); false
	 * on every later sign-in and for imported legacy accounts, which arrive
	 * with their account row.
	 */
	firstSignIn: boolean;
	/** This sign-in created the user row. */
	isNewUser: boolean;
	user: SteamUser;
}

/** One more than the unique rows (user, account) another request can win. */
const CREATE_TRIES = 3;

/**
 * Find the user owning the `steam` account, or create user + account. Another
 * sign-in, or the player's first join on a game server, may create the same
 * rows at this moment (duplicate key): then they are read and used, so both
 * sign-ins go through.
 */
export async function findOrCreateSteamUser(
	ctx: GenericEndpointContext,
	steamId: string,
	summary: SteamPlayerSummary | null,
	tries = CREATE_TRIES
): Promise<SteamUserResult> {
	try {
		return await findOrCreateOnce(ctx, steamId, summary);
	} catch (error) {
		if (tries <= 1 || !isDuplicateKeyError(error)) {
			throw error;
		}
		return findOrCreateSteamUser(ctx, steamId, summary, tries - 1);
	}
}

async function findOrCreateOnce(
	ctx: GenericEndpointContext,
	steamId: string,
	summary: SteamPlayerSummary | null
): Promise<SteamUserResult> {
	const adapter = ctx.context.internalAdapter;
	const name = summary?.personaname || `Steam ${steamId}`;
	const image = summary?.avatarfull || summary?.avatarmedium || null;
	const account = await adapter.findAccountByKey({
		accountId: steamId,
		providerId: "steam",
	});
	let user: SteamUser | null = account
		? await adapter.findUserById(account.userId)
		: null;
	let isNewUser = false;
	let firstSignIn = false;
	if (!user) {
		const email = `${steamId}@steam.invalid`;
		const existing = await adapter.findUserByEmail(email);
		user =
			existing?.user ??
			(await adapter.createUser(
				{ email, emailVerified: false, image, name, steamId },
				{ method: "steam" }
			));
		isNewUser = !existing;
		if (!account) {
			// A concurrent callback that got here first makes this throw
			// (duplicate key), so only one request is the first sign-in.
			await adapter.createAccount({
				accountId: steamId,
				providerId: "steam",
				userId: user.id,
			});
			firstSignIn = true;
		}
	}
	const patch: Record<string, unknown> = {};
	if (user.steamId !== steamId) {
		patch.steamId = steamId;
	}
	if (summary && !isNewUser && user.name !== name) {
		patch.name = name;
	}
	if (summary && !isNewUser && image && user.image !== image) {
		patch.image = image;
	}
	if (Object.keys(patch).length > 0) {
		user = await adapter.updateUser(user.id, patch);
	}
	return { firstSignIn, isNewUser, user };
}
