// Signed-in users for the suites that drive the app over HTTP: a real Better
// Auth user (created the way the admin path creates one), the profile row the
// site reads and a session cookie signed like the one Better Auth sets.
// Test-only; the caller owns the steamId scheme, the role and the database.
import type { Auth } from "@hype/auth";
import { ProfileModel, UserModel } from "@hype/db";

import { signSessionToken } from "../scripts/lib/test-session";

/** What a suite needs to sign users in: the app's auth, its origin and secret. */
export interface TestAuthEnv {
	auth: Auth;
	origin: string;
	secret: string;
}

export interface TestUserInput {
	/**
	 * Store the steamId on the user row too, as a Steam sign-in does
	 * (default true). The profile always carries it.
	 */
	linkSteamId?: boolean;
	name: string;
	role: string;
	steamId: string;
}

/** Extra profile fields (balances, streaks) over `name`, `steamId`, `userId`. */
export type ProfileFields = Record<string, unknown>;

export interface ProfileUser {
	id: string;
	name: string;
	steamId: string;
}

export interface SessionUser extends ProfileUser {
	/** `Cookie` request header of the user's session. */
	cookie: string;
}

/** The `Cookie` header for a session token, signed with the app's secret. */
export const sessionCookie = (token: string, secret: string): string =>
	`hype.session_token=${signSessionToken(token, secret)}`;

/** A Better Auth user row; returns its id. */
export async function createAuthUser(
	env: Pick<TestAuthEnv, "auth">,
	{ linkSteamId = true, name, role, steamId }: TestUserInput
): Promise<string> {
	const ctx = await env.auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name,
			role,
		},
		{ method: "admin" }
	);
	if (linkSteamId) {
		await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	}
	return user.id;
}

/** A user plus its profile; `profile` adds or overrides profile fields. */
export async function createProfileUser(
	env: Pick<TestAuthEnv, "auth">,
	input: TestUserInput & { profile?: ProfileFields }
): Promise<ProfileUser> {
	const id = await createAuthUser(env, input);
	await ProfileModel.create({
		name: input.name,
		steamId: input.steamId,
		userId: id,
		...input.profile,
	});
	return { id, name: input.name, steamId: input.steamId };
}

/** A fresh session of `userId`, as its signed `Cookie` header. */
export async function mintSessionCookie(
	env: Pick<TestAuthEnv, "auth" | "secret">,
	userId: string
): Promise<string> {
	const ctx = await env.auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	return sessionCookie(session.token, env.secret);
}

/** A user with a profile and a live session. */
export async function createSessionUser(
	env: Pick<TestAuthEnv, "auth" | "secret">,
	input: TestUserInput & { profile?: ProfileFields }
): Promise<SessionUser> {
	const user = await createProfileUser(env, input);
	return { ...user, cookie: await mintSessionCookie(env, user.id) };
}

/** The nth steamId (from 1) of a suite's block starting at `base`. */
export const steamIdAt = (base: bigint, n: number): string =>
	String(base + BigInt(n));

export interface SessionUserOptions {
	/** Display name, or a function of the running number (default `<role>-<n>`). */
	name?: string | ((n: number) => string);
	profile?: ProfileFields;
}

/**
 * A suite's `makeUser(role, options)`: signed-in users numbered 1, 2, ... with
 * steamIds from the suite's own block (`steamIdBase` + n), so suites sharing
 * one database never collide.
 */
export function sessionUserFactory(
	env: Pick<TestAuthEnv, "auth" | "secret">,
	{ linkSteamId, steamIdBase }: { linkSteamId?: boolean; steamIdBase: bigint }
): (role: string, options?: SessionUserOptions) => Promise<SessionUser> {
	let n = 0;
	return (role, { name, profile } = {}) => {
		n += 1;
		const label =
			typeof name === "function" ? name(n) : (name ?? `${role}-${n}`);
		return createSessionUser(env, {
			linkSteamId,
			name: label,
			profile,
			role,
			steamId: steamIdAt(steamIdBase, n),
		});
	};
}
