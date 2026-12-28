// Auto seed and welcome boost numbers are saved whole (#4429): a page that was
// opened before somebody else's change must not put the old ones back.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { AutoSeedRules } from "@hype/contracts/auto-seed";
import type { WelcomeBoostRules } from "@hype/contracts/welcome-boost";

import {
	buildApp,
	connect,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	send,
} from "./maps-commands.testing";

interface Rules {
	autoSeed: AutoSeedRules;
	welcomeBoost: WelcomeBoostRules;
}

const root = buildApp("root");
const read = async () =>
	(await (await send(root, "GET", "/admin/config")).json()) as Rules;
const save = (body: Partial<Rules> & { was?: Partial<Rules> }) =>
	send(root, "PUT", "/admin/config", body);

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

describe("PUT /admin/config with the numbers the page started from", () => {
	test("a save from an old page is refused and changes nothing", async () => {
		const { autoSeed: opened } = await read();
		const off = { ...opened, enabled: false };
		expect(
			(await save({ autoSeed: off, was: { autoSeed: opened } })).status
		).toBe(200);

		const old = await save({
			autoSeed: { ...opened, busyPercent: 60 },
			was: { autoSeed: opened },
		});
		expect(old.status).toBe(409);
		expect(await errorCode(old)).toBe("CONFIG_CHANGED");
		expect((await read()).autoSeed).toEqual(off);

		const fresh = await save({
			autoSeed: { ...off, busyPercent: 60 },
			was: { autoSeed: off },
		});
		expect(fresh.status).toBe(200);
		expect((await read()).autoSeed).toEqual({ ...off, busyPercent: 60 });
		expect((await logMessages()).some((m) => m.includes("was"))).toBe(false);
	});

	test("each block is checked on its own", async () => {
		const opened = await read();
		const boost = { ...opened.welcomeBoost, creditsOn: false, newDays: 5 };
		await save({ welcomeBoost: boost, was: opened });
		expect(
			(
				await save({
					autoSeed: { ...opened.autoSeed, maxPingMs: 90 },
					was: { autoSeed: opened.autoSeed },
				})
			).status
		).toBe(200);
		expect(
			(
				await save({
					was: { welcomeBoost: opened.welcomeBoost },
					welcomeBoost: { ...opened.welcomeBoost, newDays: 6 },
				})
			).status
		).toBe(409);
		expect((await read()).welcomeBoost).toEqual(boost);
	});

	test("without them a save goes through as before", async () => {
		const { autoSeed } = await read();
		await save({ autoSeed: { ...autoSeed, maxPingMs: 90 } });
		const res = await save({ autoSeed: { ...autoSeed, maxPingMs: 80 } });
		expect(res.status).toBe(200);
		expect((await read()).autoSeed.maxPingMs).toBe(80);
	});
});
