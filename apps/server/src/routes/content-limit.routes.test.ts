// The launcher asks for each pack's file list. Several players behind one
// address who install every pack at once must all get theirs.
import { expect, test } from "bun:test";

import { callApi, registerGuildTestDb } from "./guilds-test-kit";

const { memoryRateLimits } = await import("../lib/http");

registerGuildTestDb();

const PLAYERS = 5;
const PACKS = 22;

test("five launchers at one address can install every pack in a minute", async () => {
	memoryRateLimits.clear();
	const answers = await Promise.all(
		Array.from({ length: PLAYERS * PACKS }, () =>
			callApi("GET", "/api/content/packs/maps-ma/manifest", null)
		)
	);
	// No pack is published in the test database.
	expect([...new Set(answers.map((res) => res.status))]).toEqual([404]);
});
