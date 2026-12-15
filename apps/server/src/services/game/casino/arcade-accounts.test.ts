// The `arcade` section per kind of account, read through the real snapshot
// route: staff, a SteamID never linked to titan.tf, a profile with no user,
// and a linked player who confirmed 18+. Staff get no bypass: the answer is
// the account's own age answer, whatever its role (same as the website's
// adultGate). The plugin side of these exact bodies is TitanArcade_FromSection
// (game/tests/titan-livetest.sp Arcade_Case); set ARCADE_BODIES_OUT to a path
// to write them for the live proof.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { writeFileSync } from "node:fs";
import { FeatureFlagModel, ProfileModel, UserModel } from "@hype/db";

import type { App } from "../../../app";
import { testEnvOverride } from "../../../testing/test-env";
import { clearFlagsCache } from "../../core/flags";
import { steamEmail } from "../core/players";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { join } from "./casino-test-helpers";

const STAFF = "76561198000000201";
const UNLINKED = "76561198000000202";
const ADULT = "76561198000000203";
const NO_USER = "76561198000000204";

let app: App;
const bodies: Record<string, unknown> = {};

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["FeatureFlag", "GamePresence", "GamePlayerRev"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await FeatureFlagModel.deleteMany({});
	clearFlagsCache();
});

afterAll(() => {
	const out = testEnvOverride("ARCADE_BODIES_OUT");
	if (out) {
		writeFileSync(out, `${JSON.stringify(bodies, null, 2)}\n`);
	}
});

/** A titan.tf account that signed in with Steam (the website's link). */
function linkedUser(
	steamId: string,
	fields: { ageBracket?: string; role?: string }
) {
	return UserModel.create({
		email: `${steamId}@example.test`,
		emailVerified: true,
		name: `Linked ${steamId.slice(-3)}`,
		steamId,
		...fields,
	});
}

/** The exact `arcade` body an official server with the player gets. */
async function arcadeBody(steamId: string, label: string) {
	const sim = await createSimServer(app);
	await join(sim, [steamId]);
	return read(sim, steamId, label);
}

async function read(
	sim: Awaited<ReturnType<typeof createSimServer>>,
	steamId: string,
	label: string
) {
	const res = await sim.snapshot(steamId, { sections: ["arcade"] });
	expect(res.status).toBe(200);
	const sections = res.body?.sections as Record<string, unknown> | undefined;
	expect(sections).toBeDefined();
	const body = sections?.arcade;
	bodies[label] = body;
	return body;
}

describe("arcade section per account", () => {
	test("staff without an 18+ answer are refused like anyone (no bypass)", async () => {
		for (const [i, role] of (["mod", "admin", "root"] as const).entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: each role needs its own cleared game DB, one after another
			await clearGameDb();
			const steamId = `7656119800000021${i}`;
			await linkedUser(steamId, { role });
			expect(await arcadeBody(steamId, `staff-${role}-no-answer`)).toEqual({
				adult: false,
				enabled: true,
			});
		}
	});

	test("staff who confirmed 18+ are allowed through the answer, not the role", async () => {
		await linkedUser(STAFF, { ageBracket: "18plus", role: "admin" });
		expect(await arcadeBody(STAFF, "staff-admin-18plus")).toEqual({
			adult: true,
			enabled: true,
		});
	});

	test("a SteamID never linked to titan.tf gets a game-made account with no answer", async () => {
		expect(await UserModel.countDocuments({ steamId: UNLINKED })).toBe(0);
		expect(await arcadeBody(UNLINKED, "unlinked")).toEqual({
			adult: false,
			enabled: true,
		});
		const user = await UserModel.findOne({ steamId: UNLINKED }).lean();
		expect(user?.email).toBe(steamEmail(UNLINKED));
		expect(user?.role).toBe("user");
		expect(user?.ageBracket).toBeUndefined();
	});

	test("a profile with no user at all is refused", async () => {
		const sim = await createSimServer(app);
		await join(sim, [NO_USER]);
		await ProfileModel.updateOne(
			{ steamId: NO_USER },
			{ $unset: { userId: 1 } }
		);
		expect(await read(sim, NO_USER, "profile-without-user")).toEqual({
			adult: false,
			enabled: true,
		});
	});

	test("a linked player under 18 is refused", async () => {
		await linkedUser(ADULT, { ageBracket: "under18" });
		expect(await arcadeBody(ADULT, "linked-under18")).toEqual({
			adult: false,
			enabled: true,
		});
	});

	test("a linked player who confirmed 18+ is allowed", async () => {
		await linkedUser(ADULT, { ageBracket: "18plus" });
		expect(await arcadeBody(ADULT, "linked-18plus")).toEqual({
			adult: true,
			enabled: true,
		});
	});

	test("with the arcade flag off the section says disabled (plugin hides)", async () => {
		await FeatureFlagModel.create({ enabled: false, key: "arcade" });
		await linkedUser(ADULT, { ageBracket: "18plus" });
		expect(await arcadeBody(ADULT, "linked-18plus-flag-off")).toEqual({
			adult: true,
			enabled: false,
		});
	});

	test("another official server without the player gets NOT_PRESENT", async () => {
		await linkedUser(ADULT, { ageBracket: "18plus" });
		const sim = await createSimServer(app);
		await join(sim, [ADULT]);
		const other = await createSimServer(app);
		expect(await read(other, ADULT, "not-present")).toEqual({
			error: "NOT_PRESENT",
		});
	});
});
