#!/usr/bin/env bun
/**
 * Dev/test only: sign in as a seeded user without Steam.
 *
 *   HYPE_TEST_SESSIONS=true bun run test:session --user u06
 *   HYPE_TEST_SESSIONS=true bun run test:session --role admin --format storage-state \
 *     --origin http://localhost:3101 --out e2e/.auth/admin.json
 *
 * Creates a real Better Auth session (internal adapter, same row a Steam
 * sign-in writes) and prints the signed cookie:
 *   --format header        `hype.session_token=…` (default; for curl -H "Cookie: …")
 *   --format json          { cookieName, cookieValue, expiresAt, user }
 *   --format storage-state Playwright storageState (needs --origin)
 * Users: --user <demo key (u06, root…) | SteamID64 | user id>, or --role
 * <user|mod|admin|root> (first unbanned demo user with exactly that role).
 *
 * Refuses unless HYPE_TEST_SESSIONS=true, NODE_ENV is not production and
 * BETTER_AUTH_URL is not https. There is no HTTP endpoint for this.
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
	options: {
		format: { default: "header", type: "string" },
		origin: { type: "string" },
		out: { type: "string" },
		role: { type: "string" },
		user: { type: "string" },
	},
});

process.env.JOBS_ENABLED = "false";
const { ENV } = await import("../env.server");
const { assertTestSessionsAllowed, mintSession } = await import(
	"./lib/test-session"
);
try {
	assertTestSessionsAllowed(ENV);
} catch (error) {
	console.error((error as Error).message);
	process.exit(1);
}

const { mongoose, UserModel } = await import("@hype/db");
const { auth } = await import("../services");
const { DEMO_PEOPLE, demoSteamId } = await import("./seed-demo/data");

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

interface FoundUser {
	_id: unknown;
	banned?: boolean | null;
	name: string;
	role?: string | null;
	steamId?: string | null;
}

async function findUser(): Promise<FoundUser | null> {
	if (args.user) {
		const index = DEMO_PEOPLE.findIndex((p) => p.key === args.user);
		const steamId = index >= 0 ? demoSteamId(index) : args.user;
		const or: Record<string, unknown>[] = [{ steamId }];
		if (OBJECT_ID_RE.test(args.user)) {
			or.push({ _id: args.user });
		}
		return await UserModel.findOne({ $or: or }).lean<FoundUser>();
	}
	if (args.role) {
		const steamIds = DEMO_PEOPLE.map((_, i) => demoSteamId(i));
		return await UserModel.findOne({
			banned: { $ne: true },
			role: args.role,
			steamId: { $in: steamIds },
		})
			.sort({ steamId: 1 })
			.lean<FoundUser>();
	}
	console.error("Pass --user <key|steamId|id> or --role <role>");
	process.exit(1);
}

let code = 0;
try {
	const user = await findUser();
	if (!user) {
		throw new Error(
			"No such user — seed the database first (bun run db:seed:demo)"
		);
	}
	const minted = await mintSession(
		auth,
		String(user._id),
		ENV.BETTER_AUTH_SECRET
	);
	const summary = {
		id: String(user._id),
		name: user.name,
		role: user.role ?? "user",
		steamId: user.steamId ?? null,
	};
	let output: string;
	if (args.format === "json") {
		output = JSON.stringify({
			cookieName: minted.cookieName,
			cookieValue: minted.cookieValue,
			expiresAt: minted.expiresAt.toISOString(),
			user: summary,
		});
	} else if (args.format === "storage-state") {
		if (!args.origin) {
			throw new Error("--format storage-state needs --origin");
		}
		const url = new URL(args.origin);
		output = JSON.stringify(
			{
				cookies: [
					{
						domain: url.hostname,
						expires: Math.floor(minted.expiresAt.getTime() / 1000),
						httpOnly: true,
						name: minted.cookieName,
						path: "/",
						sameSite: "Lax",
						secure: url.protocol === "https:",
						value: minted.cookieValue,
					},
				],
				origins: [],
			},
			null,
			2
		);
	} else {
		output = minted.header;
	}
	if (args.out) {
		await writeFile(args.out, `${output}\n`);
		console.error(
			`session for ${summary.name} (${summary.role}) → ${args.out}`
		);
	} else {
		console.log(output);
	}
} catch (error) {
	console.error((error as Error).message);
	code = 1;
} finally {
	await mongoose.disconnect();
}
process.exit(code);
