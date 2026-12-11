// Legacy medals over HTTP: no route writes who holds a medal. The roster
// (`LegacyVeteranModel`) is read by one service file and written by none, the
// flair routes never write it or an unlock, a request cannot set the year on
// the medal, and a player who is not on the roster cannot wear one.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL =
	process.env.FLAIR_LEGACY_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { LEGACY_BADGE_TITAN1, LEGACY_BADGE_TITAN2 } = await import(
	"@hype/contracts/flair-catalog"
);
const {
	FlairUnlockModel,
	LegacyVeteranModel,
	mongoose,
	ProfileModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { makeUser, mintSession } = await import("../authz/personas");
const { sessionCookie } = await import("../testing/session-users");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
const SRC = join(import.meta.dir, "..");
let ip = 0;

async function signedIn(label: string, joinedAt?: Date | null) {
	const user = await makeUser(env, "user", label);
	if (joinedAt !== undefined) {
		await LegacyVeteranModel.create({
			joinedAt,
			legacyId: ip + 1,
			steamId: user.steamId,
		});
	}
	const cookie = sessionCookie(await mintSession(env, user.id), env.secret);
	return { ...user, cookie };
}

function req(method: string, path: string, cookie: string, body?: unknown) {
	ip += 1;
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			...(body === undefined ? {} : { "content-type": "application/json" }),
			cookie,
			"idempotency-key": randomUUID(),
			origin: ORIGIN,
			"x-real-ip": `10.45.0.${ip % 250}`,
		},
		method,
	});
}

/** Every non-test source file under apps/server/src. */
function sourceFiles(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			return sourceFiles(path);
		}
		return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [path] : [];
	});
}

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel, LegacyVeteranModel].map((m) =>
			m.init()
		)
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("no route writes medal ownership", () => {
	test("the roster is read in one service file, with findOne only", () => {
		const users = sourceFiles(SRC)
			.filter((file) => {
				const text = readFileSync(file, "utf8");
				return (
					text.includes("LegacyVeteranModel") ||
					text.includes("legacy_veterans")
				);
			})
			.map((file) => relative(SRC, file).replaceAll("\\", "/"));
		expect(users).toEqual(["services/flair/legacy.ts"]);
		const legacy = readFileSync(join(SRC, "services/flair/legacy.ts"), "utf8");
		expect(
			[...legacy.matchAll(/LegacyVeteranModel\.(?<field>\w+)/gu)].map(
				(m) => m[1]
			)
		).toEqual(["findOne"]);
	});

	test("the year comes from the roster, never from the request", async () => {
		const veteran = await signedIn("legacy-vet", new Date("2020-03-04Z"));
		const mine = await req("GET", "/api/flair/mine", veteran.cookie);
		expect(mine.status).toBe(200);
		const body = (await mine.json()) as { badgeYear: number; owned: string[] };
		expect(body.badgeYear).toBe(2020);
		expect(body.owned).toContain(LEGACY_BADGE_TITAN2);

		const worn = await req("PUT", "/api/flair/equip", veteran.cookie, {
			badgeYear: 2018,
			itemId: LEGACY_BADGE_TITAN2,
			kind: "badge",
		});
		expect(worn.status).toBe(200);
		expect(await worn.json()).toEqual({
			equipped: { badge: LEGACY_BADGE_TITAN2, badgeYear: 2020 },
		});
	});

	test("a player who is not on the roster cannot wear a medal, and nothing is written", async () => {
		const newcomer = await signedIn("legacy-newcomer");
		const rosterBefore = await LegacyVeteranModel.countDocuments();
		for (const itemId of [LEGACY_BADGE_TITAN1, LEGACY_BADGE_TITAN2]) {
			// biome-ignore lint/performance/noAwaitInLoops: two requests, in order
			const res = await req("PUT", "/api/flair/equip", newcomer.cookie, {
				itemId,
				kind: "badge",
			});
			expect(res.status).toBe(403);
		}
		const mine = await req("GET", "/api/flair/mine", newcomer.cookie);
		const body = (await mine.json()) as { badgeYear: null; owned: string[] };
		expect(body.badgeYear).toBeNull();
		expect(body.owned.some((id) => id.startsWith("badge-"))).toBe(false);
		expect(await LegacyVeteranModel.countDocuments()).toBe(rosterBefore);
		expect(
			await LegacyVeteranModel.exists({ steamId: newcomer.steamId })
		).toBeNull();
		expect(await FlairUnlockModel.countDocuments()).toBe(0);
		const profile = await ProfileModel.findOne(
			{ steamId: newcomer.steamId },
			{ flair: 1 }
		).lean<{ flair?: unknown }>();
		expect(profile?.flair).toBeUndefined();
	});
});
