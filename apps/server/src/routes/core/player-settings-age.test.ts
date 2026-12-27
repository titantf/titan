// Turning on "Open Chests Automatically" or "Hatch Pet Eggs Automatically"
// (#2281) asks for the 18+ answer, as opening a chest by hand does; turning it
// off, and every other setting, does not.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { setAgeChecksForTests } from "../../lib/age-checks";
import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import {
	type SessionUser,
	sessionUserFactory,
} from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp();
const { mongoose, UserModel } = await import("@hype/db");

const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_228_100_000n,
});

beforeAll(async () => {
	setAgeChecksForTests(true);
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	setAgeChecksForTests(false);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const save = (user: SessionUser, patch: Record<string, unknown>) =>
	app.request("/api/core/player-settings", {
		body: JSON.stringify(patch),
		headers: {
			"content-type": "application/json",
			cookie: user.cookie,
			origin: authEnv.origin,
		},
		method: "PATCH",
	});

async function userOf(ageBracket: string) {
	const user = await makeUser("user");
	await UserModel.updateOne({ _id: user.id }, { $set: { ageBracket } });
	return user;
}

describe("the 18+ answer for openings that run by themselves", () => {
	test.each(["autoOpenChests", "autoHatchEggs"])(
		"%s needs it to go on, not to go off",
		async (key) => {
			const young = await userOf("16plus");
			const refused = await save(young, { [key]: true });
			expect(refused.status).toBe(403);
			expect(await refused.json()).toMatchObject({
				error: { code: "ADULT_CONFIRMATION_REQUIRED" },
			});
			expect((await save(young, { [key]: false })).status).toBe(200);

			const adult = await userOf("18plus");
			const saved = await save(adult, { [key]: true });
			expect(saved.status).toBe(200);
			expect(await saved.json()).toMatchObject({ values: { [key]: true } });
		}
	);

	test("other settings do not ask", async () => {
		const young = await userOf("16plus");
		expect((await save(young, { autoConvert: true })).status).toBe(200);
	});
});
