// With TF2_STEAM_API_ENABLED unset, as in production until Security's review,
// every /api/tf2/steam route answers 404 FEATURE_OFF before anything else:
// signed in or not, with a good or a bad query, and Steam is never asked.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { TF2_STEAM_API_PATH } from "@hype/contracts/tf2-steam";

import {
	createFakeSteam,
	fakeSteamReader,
} from "../../services/tf2/steam/testing/fake-steam";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { setTestEnv } from "../../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });
delete process.env.TF2_STEAM_API_ENABLED;

const { mongoose } = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { featureOn } = await import("../../lib/feature-gate");
const { sessionUserFactory } = await import("../../testing/session-users");
const { setDefaultSteamReader } = await import(
	"../../services/tf2/steam/default-reader"
);

const app = createApp();
const steam = createFakeSteam();
const STEAM_ID = "76561198539998001";

beforeAll(async () => {
	await resetTestDatabase();
	steam.setBackpack(STEAM_ID, []);
	setDefaultSteamReader(fakeSteamReader(steam));
}, 60_000);

afterAll(async () => {
	setDefaultSteamReader(null);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const PATHS = [
	"/status",
	`/players/resolve?q=${STEAM_ID}`,
	"/players/resolve",
	`/players/${STEAM_ID}/equipped`,
	"/players/not-an-id/equipped",
	"/me/equipped",
	"/me/equipped?refresh=true",
];

describe("/api/tf2/steam with TF2_STEAM_API_ENABLED unset", () => {
	test("the flag reads as off", () => {
		expect(featureOn("TF2_STEAM_API_ENABLED")).toBe(false);
	});

	test("every route answers 404 FEATURE_OFF, signed out and signed in", async () => {
		const user = await sessionUserFactory(
			{ auth, secret: ENV.BETTER_AUTH_SECRET },
			{ steamIdBase: 76_561_198_539_997_000n }
		)("user");
		const answers: string[] = [];
		for (const path of PATHS) {
			for (const cookie of [undefined, user.cookie]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request at a time
				const res = await app.request(`${TF2_STEAM_API_PATH}${path}`, {
					headers: cookie ? { cookie } : {},
				});
				const body = (await res.json()) as { error?: { code?: string } };
				answers.push(`${path} ${res.status} ${body.error?.code}`);
			}
		}
		expect(answers).toEqual(
			PATHS.flatMap((path) => [
				`${path} 404 FEATURE_OFF`,
				`${path} 404 FEATURE_OFF`,
			])
		);
		expect(steam.calls).toHaveLength(0);
	});
});
