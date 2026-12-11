// Shared setup of the /api/titles route suites: the real app on the test
// database, signed-in players of any role, and prepared data. Importing this
// module points the app at the test database before the app is loaded.
import { createHmac } from "node:crypto";
import type { TitleCard, TitlesPage } from "@hype/contracts/titles";
import type { TestPlayer } from "../services/titles/testing";
import { SERVER_TEST_DB_URL } from "../testing/db";
import { setTestEnv } from "../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

export const { DailyTitleModel, mongoose, ProfileModel, ServerLogModel } =
	await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
export const { awardDay, awardWeek } = await import("../services/titles/award");
export const { clearTitleHolders, titleRefOf } = await import(
	"../services/titles/holders"
);
export const { addDays, dayStart, utcDayKey, weekDays, weekStartKey } =
	await import("../services/titles/periods");
const { clearTitleRaces } = await import("../services/titles/race");
export const t = await import("../services/titles/testing");
const { clearCache } = await import("../services/stats/cache");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

export const NOW = new Date();
export const TODAY = utcDayKey(NOW);
export const YESTERDAY = addDays(TODAY, -1);
export const MONDAY = weekStartKey(NOW);
export const LAST_WEEK = weekDays(addDays(MONDAY, -7));
export const at = (hour: number, day = YESTERDAY) =>
	new Date(dayStart(day).getTime() + hour * 3_600_000);

export type Signed = TestPlayer & { cookie: string };

let seq = 0;
/** A signed-in player with a profile (and a session cookie). */
export async function signIn(
	role = "user",
	profile: Record<string, unknown> = {}
): Promise<Signed> {
	seq += 1;
	const steamId = String(76_561_198_430_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${seq}`,
			role,
			steamId,
		},
		{ method: "admin" }
	);
	const userId = new mongoose.Types.ObjectId(user.id);
	await ProfileModel.create({
		name: `${role}-${seq}`,
		steamId,
		userId,
		...profile,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
		userId,
	};
}

export const call = (
	method: string,
	path: string,
	as?: { cookie: string } | null,
	body?: unknown,
	key: string | null = crypto.randomUUID()
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			...(as ? { cookie: as.cookie } : {}),
			...(method !== "GET" && key ? { "idempotency-key": key } : {}),
			origin: ORIGIN,
		},
		method,
	});

export const pageFor = async (as?: { cookie: string }) =>
	(await (await call("GET", "/api/titles", as)).json()) as TitlesPage;

export const card = (page: TitlesPage, id: string): TitleCard => {
	const found = [...page.daily, ...page.regions].find((c) => c.id === id);
	if (!found) {
		throw new Error(`no card ${id}`);
	}
	return found;
};

/** `player` gifted `count` different players at `hour` of `day`. */
export async function gifted(
	player: TestPlayer,
	count: number,
	day: string,
	hour = 3
) {
	const others = await Promise.all(
		Array.from({ length: count }, () => t.makePlayer())
	);
	await Promise.all(
		others.map((to, i) =>
			t.gift(player, to, new Date(at(hour, day).getTime() + i * 1000))
		)
	);
}

/** Forget what the app caches between requests. */
export const fresh = () => {
	clearTitleHolders();
	clearTitleRaces();
	clearCache();
};
