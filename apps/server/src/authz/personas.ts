// Personas for the authorization matrix (authz/*.test.ts): real Better Auth
// users + sessions in the suite's own database, a game server token, an
// in-game MOTD scoped session and a native-app (Expo) session. Test-only.
import { randomUUID } from "node:crypto";

import { GameServerModel, UserModel } from "@hype/db";
import type { TestAuthEnv } from "../testing/session-users";
import {
	createProfileUser,
	sessionCookie,
	steamIdAt,
} from "../testing/session-users";

export type PersonaName =
	| "anon"
	| "userA"
	| "userB"
	| "mod"
	| "admin"
	| "root"
	| "game"
	| "motd"
	| "native";

export interface Persona {
	/** Request headers this persona sends (cookie / bearer / origin). */
	headers: () => Record<string, string>;
	id: string | null;
	name: PersonaName;
	/** Effective site role (`null` for no session). */
	role: string | null;
	steamId: string | null;
	/** Re-mint the session after a route revoked it (sign-out, revoke-others…). */
	token: string | null;
}

// Random base: a reused (seeded) database may already hold earlier probe users.
let seq = Math.floor(Math.random() * 1_000_000) * 100;

export async function makeUser(
	env: TestAuthEnv,
	role: string,
	label: string
): Promise<{ id: string; steamId: string }> {
	seq += 1;
	const { id, steamId } = await createProfileUser(env, {
		name: label,
		role,
		steamId: steamIdAt(76_561_198_300_000_000n, seq),
	});
	return { id, steamId };
}

export async function mintSession(
	env: TestAuthEnv,
	userId: string,
	scoped = false
): Promise<string> {
	const ctx = await env.auth.$context;
	const session = scoped
		? await ctx.internalAdapter.createSession(
				userId,
				true,
				{
					expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
					scope: "game-motd",
				},
				true
			)
		: await ctx.internalAdapter.createSession(userId);
	return session.token;
}

/** Every persona of the matrix. `motd` is an ADMIN underneath (role must be dropped). */
export async function createPersonas(
	env: TestAuthEnv,
	gameToken: string
): Promise<Record<PersonaName, Persona>> {
	const personas = {} as Record<PersonaName, Persona>;
	const cookieOf = (p: Persona) =>
		p.token ? sessionCookie(p.token, env.secret) : "";
	const add = async (
		name: PersonaName,
		role: string | null,
		build: (p: Persona) => Record<string, string>,
		opts: { scoped?: boolean; userRole?: string } = {}
	) => {
		const persona: Persona = {
			headers: () => build(persona),
			id: null,
			name,
			role,
			steamId: null,
			token: null,
		};
		if (role !== null) {
			const u = await makeUser(env, opts.userRole ?? role, `authz-${name}`);
			persona.id = u.id;
			persona.steamId = u.steamId;
			persona.token = await mintSession(env, u.id, opts.scoped);
		}
		personas[name] = persona;
	};
	const web = (p: Persona) => ({ cookie: cookieOf(p), origin: env.origin });
	await add("anon", null, () => ({ origin: env.origin }));
	await add("userA", "user", web);
	await add("userB", "user", web);
	await add("mod", "mod", web);
	await add("admin", "admin", web);
	await add("root", "root", web);
	// Game server: token only, no cookie, no Origin (server-to-server).
	await add("game", null, () => ({ authorization: `Bearer ${gameToken}` }));
	// In-game browser: scoped session of an ADMIN (the scope must drop staff rights).
	await add("motd", "user", web, { scoped: true, userRole: "admin" });
	// Expo app: cookie header + `expo-origin` (no Origin header, like @better-auth/expo).
	await add("native", "user", (p) => ({
		cookie: cookieOf(p),
		"expo-origin": "hype://",
	}));
	return personas;
}

/** Re-mint sessions a probed route revoked (revoke-others, staff revoke…). */
export async function refreshSessions(
	env: TestAuthEnv,
	personas: Record<PersonaName, Persona>,
	alive: (token: string) => Promise<boolean>
) {
	await Promise.all(
		Object.values(personas).map(async (p) => {
			if (p.id && p.token && !(await alive(p.token))) {
				p.token = await mintSession(env, p.id, p.name === "motd");
			}
		})
	);
	// A probed ban (staff routes on fake ids never hit a real user, but be safe).
	await UserModel.updateMany(
		{
			_id: {
				$in: Object.values(personas).flatMap((p) => (p.id ? [p.id] : [])),
			},
		},
		{ $set: { banned: false } }
	);
}

export async function createGameServer(
	rotate: (id: string) => Promise<string | null>
): Promise<{ id: string; token: string }> {
	const server = await GameServerModel.create({
		address: `10.77.${Math.floor(seq / 200) % 250}.${(seq % 200) + 1}:27015`,
		alias: "authz probe",
		trust: "official",
	});
	const token = await rotate(String(server._id));
	if (!token) {
		throw new Error("token rotation failed");
	}
	return { id: String(server._id), token };
}

export const newKey = () => randomUUID();
