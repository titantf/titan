// Team mission goal scaling (`MISSION_SCALE`): the formula table, clamp and
// rounding, and parity of the generated SourcePawn stocks with the TypeScript
// (the stocks are run as integer maths with BigInt, which truncates its
// division exactly like SourcePawn's `int /`).
import { describe, expect, test } from "bun:test";

import { renderDomainInclude } from "../scripts/gen-sp";
import {
	catalogue,
	defineTuning,
	MISSION_SCALE,
	missionGoal,
	missionGoalFactor,
	missionObjectiveGoal,
	missionPlayingTo,
	missionScaleHumans,
} from "./index";

const HUMANS = [1, 5, 6, 12, 18, 24, 32];

describe("formula table", () => {
	test("humans are clamped to 6..24 (factor 0.5 to 2.0)", () => {
		expect(HUMANS.map(missionScaleHumans)).toEqual([6, 6, 6, 12, 18, 24, 24]);
		expect(HUMANS.map(missionGoalFactor)).toEqual([
			0.5, 0.5, 0.5, 1, 1.5, 2, 2,
		]);
	});

	test("single objective: a pool entry of 50 points", () => {
		expect(HUMANS.map((h) => missionObjectiveGoal(50, h))).toEqual([
			25, 25, 25, 50, 75, 100, 100,
		]);
	});

	test("scoring: playing-to is 10 per human", () => {
		expect(HUMANS.map(missionPlayingTo)).toEqual([
			60, 60, 60, 120, 180, 240, 240,
		]);
		expect(MISSION_SCALE.scorePerHuman).toBe(10);
	});
});

describe("clamp and rounding", () => {
	test("the humans count is a whole number inside the floor and cap", () => {
		expect(missionScaleHumans(0)).toBe(6);
		expect(missionScaleHumans(-3)).toBe(6);
		expect(missionScaleHumans(Number.NaN)).toBe(6);
		expect(missionScaleHumans(12.9)).toBe(12);
		expect(missionScaleHumans(101)).toBe(24);
	});

	test("goals round half up and are at least 1", () => {
		expect(missionGoal(1, 6)).toBe(1); // 0.5
		expect(missionGoal(1, 1)).toBe(1);
		expect(missionGoal(3, 6)).toBe(2); // 1.5
		expect(missionGoal(5, 6)).toBe(3); // 2.5
		expect(missionGoal(3, 18)).toBe(5); // 4.5
		expect(missionGoal(7, 13)).toBe(8); // 7.58
		expect(missionGoal(7, 11)).toBe(6); // 6.42
		expect(missionGoal(100_000, 7)).toBe(58_333); // 58 333.33
		expect(missionGoal(0, 12)).toBe(1);
	});

	test("matches round(base x humans / 12) for every small base", () => {
		for (let base = 1; base <= 500; base += 1) {
			for (let humans = 0; humans <= 40; humans += 1) {
				const h = missionScaleHumans(humans);
				const exact = Math.max(1, Math.floor((base * h) / 12 + 0.5));
				expect(missionGoal(base, humans)).toBe(exact);
			}
		}
	});

	test("more humans never lower a goal (the goal only goes up)", () => {
		for (const base of [1, 3, 7, 50, 120, 999]) {
			let previous = 0;
			for (let humans = 0; humans <= 40; humans += 1) {
				const goal = missionGoal(base, humans);
				expect(goal).toBeGreaterThanOrEqual(previous);
				previous = goal;
			}
		}
	});
});

type SpStocks = Partial<Record<string, (...args: bigint[]) => bigint>>;

/** Run the generated stocks: `#define`s inlined, `int` locals as BigInt. */
function loadSpStocks(include: string): SpStocks {
	const defines = new Map<string, string>();
	for (const [, name = "", value = ""] of include.matchAll(
		/^#define (TITAN_MISSION_SCALE_\w+) (\d+)$/gm
	)) {
		defines.set(name, value);
	}
	const start = include.indexOf("stock int TitanMission_");
	expect(start).toBeGreaterThan(-1);
	// The next tuning of the domain starts with its own values.
	const next = include.indexOf("#define", start);
	const names: string[] = [];
	const code = include
		.slice(start, next === -1 ? undefined : next)
		.replace(/\/\*\*[\s\S]*?\*\//g, "")
		.replace(
			/stock int (\w+)\(([^)]*)\)/g,
			(_, name: string, params: string) => {
				names.push(name);
				return `function ${name}(${params.replaceAll("int ", "")})`;
			}
		)
		.replace(/\bint (\w+) =/g, "let $1 =")
		.replace(
			/\bTITAN_MISSION_SCALE_\w+\b/g,
			(name) => defines.get(name) ?? name
		)
		.replace(/\b(\d+)\b/g, "$1n");
	return new Function(`${code}\nreturn { ${names.join(", ")} };`)() as SpStocks;
}

describe("generated SourcePawn", () => {
	const include = renderDomainInclude("quests-law");

	test("defines every MISSION_SCALE value", () => {
		expect(include).toContain(
			`#define TITAN_MISSION_SCALE_REFERENCE_HUMANS ${MISSION_SCALE.referenceHumans}`
		);
		expect(include).toContain(
			`#define TITAN_MISSION_SCALE_MIN_HUMANS ${MISSION_SCALE.minHumans}`
		);
		expect(include).toContain(
			`#define TITAN_MISSION_SCALE_MAX_HUMANS ${MISSION_SCALE.maxHumans}`
		);
		expect(include).toContain(
			`#define TITAN_MISSION_SCALE_SCORE_PER_HUMAN ${MISSION_SCALE.scorePerHuman}`
		);
		expect(include).toContain(
			`#define TITAN_MISSION_SCALE_RAISE_INTERVAL_SECONDS ${MISSION_SCALE.raiseIntervalSeconds}`
		);
	});

	test("the stocks give the same goals as the server", () => {
		const sp = loadSpStocks(include);
		const goal = sp.TitanMission_Goal;
		const playingTo = sp.TitanMission_PlayingTo;
		if (!(goal && playingTo)) {
			throw new Error("stocks missing");
		}
		const bases = [0, 1, 2, 3, 5, 7, 11, 12, 13, 50, 99, 1000, 123_457];
		for (let humans = 0; humans <= 40; humans += 1) {
			for (const base of bases) {
				expect(Number(goal(BigInt(base), BigInt(humans)))).toBe(
					missionGoal(base, humans)
				);
			}
			expect(Number(playingTo(BigInt(humans)))).toBe(missionPlayingTo(humans));
		}
	});
});

describe("defineTuning", () => {
	test("registers MISSION_SCALE for quests-law", () => {
		expect(catalogue.tunings.get("MISSION_SCALE")?.domain).toBe("quests-law");
	});

	test("rejects bad names, non-integer values and duplicates", () => {
		const base = { description: "x", domain: "quests-law" as const };
		expect(() =>
			defineTuning({ ...base, name: "bad-name", values: { a: 1 } })
		).toThrow();
		expect(() =>
			defineTuning({ ...base, name: "TEST_FLOAT", values: { a: 0.5 } })
		).toThrow();
		expect(() =>
			defineTuning({ ...base, name: "MISSION_SCALE", values: { a: 1 } })
		).toThrow();
	});
});
