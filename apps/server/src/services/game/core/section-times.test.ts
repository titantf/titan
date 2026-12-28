// Missing and slow parts of a snapshot or bootstrap answer (#3454): the stub, the
// end of the timer, and one log line per request with every name, time and reason.
import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { initLogger } from "evlog";
import { z } from "zod";

import type { App } from "../../../app";
import { REDACT_CONFIG } from "../../../lib/logging";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { A } from "./protocol.fixtures";
import {
	getSnapshotSection,
	type RegisteredServerSection,
	registeredServerSections,
} from "./registry";
import { sectionLine, sectionTimes } from "./section-times";

const BODY = z.object({ n: z.number() });
const STUB = { error: "UNAVAILABLE" };
const SNAPSHOT_LINE =
	/^\[game\] snapshot parts missing: (?:(?:quests \d+ ms \(database away for #\)|contracts \d+ ms \(section timeout\))(?:, |; )){2}slow: (?:\w+ \d+ ms, )*wallet \d+ ms(?:, \w+ \d+ ms)*$/;

type Event = Record<string, unknown> & { message?: string };
const events: Event[] = [];
let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	initLogger({
		drain: (ctx) => {
			events.push(ctx.event as Event);
		},
		env: { service: "hype-server" },
		redact: REDACT_CONFIG,
		silent: true,
	});
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	events.length = 0;
});

const partEvents = () =>
	events.filter((e) => String(e.message ?? "").startsWith("[game] "));

async function firstPartEvent(): Promise<Event> {
	for (let i = 0; i < 100; i += 1) {
		const [found] = partEvents();
		if (found) {
			return found;
		}
		// biome-ignore lint/performance/noAwaitInLoops: polling for the drain
		await new Promise((r) => setTimeout(r, 20));
	}
	throw new Error("no line about missing or slow parts");
}

const after = (ms: number, value: unknown) =>
	new Promise((resolve) => setTimeout(() => resolve(value), ms));

describe("parts of an answer", () => {
	test("a slow part is a stub, a part in time is its body, and each failure has a reason", async () => {
		const times = sectionTimes("snapshot", { limitMs: 60, slowMs: 20 });
		const [quick, slow, late, broken, wrong] = await Promise.all([
			times.load("quick", BODY, () => ({ n: 1 })),
			times.load("slow", BODY, () => after(30, { n: 2 })),
			times.load("late", BODY, () => after(5000, { n: 3 })),
			times.load("broken", BODY, () => {
				throw new Error("no answer for 76561198000000001");
			}),
			times.load("wrong", BODY, () => ({ n: "x" })),
		]);
		expect(quick).toEqual({ n: 1 });
		expect(slow).toEqual({ n: 2 });
		expect([late, broken, wrong]).toEqual([STUB, STUB, STUB]);
		const reasons = Object.fromEntries(
			times.missing.map((m) => [m.name, m.reason])
		);
		expect(reasons).toEqual({
			broken: "no answer for #",
			late: "section timeout",
			wrong: "wrong value at n",
		});
		expect(times.missing.find((m) => m.name === "late")?.ms).toBeGreaterThan(
			50
		);
		expect(times.slow.map((s) => s.name)).toContain("slow");
	});

	test("the timer of a part ends with the part", async () => {
		const set = spyOn(globalThis, "setTimeout");
		const clear = spyOn(globalThis, "clearTimeout");
		try {
			const times = sectionTimes("bootstrap", { limitMs: 54_321 });
			await times.load("quick", BODY, () => ({ n: 1 }));
			const at = set.mock.calls.findIndex(([, ms]) => ms === 54_321);
			expect(at).toBeGreaterThanOrEqual(0);
			const timer = set.mock.results[at]?.value;
			expect(clear.mock.calls.some(([t]) => t === timer)).toBe(true);
		} finally {
			set.mockRestore();
			clear.mockRestore();
		}
	});

	test("the line: the slowest first, no list that is empty", () => {
		expect(
			sectionLine(
				"snapshot",
				[
					{ ms: 2001, name: "quests", reason: "section timeout" },
					{ ms: 2003, name: "contracts", reason: "section timeout" },
				],
				[{ ms: 1400, name: "stats" }]
			)
		).toBe(
			"[game] snapshot parts missing: contracts 2003 ms (section timeout), quests 2001 ms (section timeout); slow: stats 1400 ms"
		);
		expect(sectionLine("bootstrap", [], [{ ms: 700, name: "law" }])).toBe(
			"[game] bootstrap parts slow: law 700 ms"
		);
	});
});

describe("one line per request", () => {
	test("a snapshot with two missing parts names both, and the slow one", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const parts = ["quests", "contracts", "wallet"].map((name) => {
			const section = getSnapshotSection(name);
			if (!section) {
				throw new Error(`no section ${name}`);
			}
			return { load: section.load, section };
		});
		const [quests, contracts, wallet] = parts;
		if (!(quests && contracts && wallet)) {
			throw new Error("three sections");
		}
		quests.section.load = () =>
			Promise.reject(new Error(`database away for ${A}`));
		contracts.section.load = () => Promise.reject(new Error("section timeout"));
		wallet.section.load = async (ctx) => {
			await after(550, null);
			return await wallet.load(ctx);
		};
		try {
			events.length = 0;
			const snap = await sim.snapshot(A);
			expect(snap.status).toBe(200);
			expect(snap.etag).toBeNull();
			expect(snap.body?.sections).toMatchObject({
				contracts: STUB,
				quests: STUB,
			});
			const event = await firstPartEvent();
			expect(event.message).toMatch(SNAPSHOT_LINE);
			expect(event.message).not.toContain(A);
			// The first failure was a timeout: the real error says more.
			expect(JSON.stringify(event.error)).toContain("database away for #");
			expect(JSON.stringify(event.error)).not.toContain(A);
			expect(event.level).toBe("error");
			expect(partEvents()).toHaveLength(1);
		} finally {
			for (const { load, section } of parts) {
				section.load = load;
			}
		}
		// The next answer has them again, with an ETag.
		const whole = await sim.snapshot(A);
		expect(whole.etag).toBeString();
	});

	test("a complete bootstrap with a slow part says so and keeps its ETag", async () => {
		const sim = await createSimServer(app);
		const section = registeredServerSections()[0] as RegisteredServerSection;
		const { load } = section;
		section.load = async (ctx) => {
			await after(550, null);
			return await load(ctx);
		};
		try {
			events.length = 0;
			const res = await sim.request("GET", "/bootstrap");
			expect(res.status).toBe(200);
			expect(res.headers.get("etag")).toBeString();
			const event = await firstPartEvent();
			expect(event.message).toStartWith("[game] bootstrap parts slow: ");
			expect(event.message).toContain(`${section.name} `);
			expect(event.level).toBe("info");
		} finally {
			section.load = load;
		}
	});
});
