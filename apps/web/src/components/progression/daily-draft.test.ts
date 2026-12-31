/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
	type DailyContractForEdit,
	dailyContractInputSchema,
} from "@hype/contracts/daily-contracts";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";

import {
	blankTask,
	dailyBody,
	dailyProblem,
	newDraft,
	savedDraft,
} from "./daily-draft";

const ID = "a".repeat(24);
const NO_DATES = { endsAt: null, startsAt: null };

const module = (code: string) => ({
	class: "count" as const,
	code,
	description: "",
	gamemodes: [],
	label: code,
});

const options = {
	gamemodes: [],
	maps: ["pl_upward"],
	modules: [module("kill")],
	servers: [],
} as unknown as PlayerContractOptions;

const saved = (map: string): DailyContractForEdit => ({
	description: "Get kills on Upward",
	enabled: true,
	endsAt: null,
	frequency: "often",
	goal: 25,
	hard: true,
	holders: 0,
	id: ID,
	pay: { battlepassXp: 5, gems: 10, xp: 100 },
	plusOnly: true,
	rarity: null,
	scope: "player",
	startsAt: null,
	task: {
		classes: ["soldier"],
		code: "kill",
		gamemodes: [],
		killTypes: [],
		maps: [map],
		mapTypes: [],
		teams: [],
		weaponGroups: [],
		weapons: [],
	},
	timeLimitHours: null,
	version: null,
});

describe("dailyBody", () => {
	test("a new contract can be sent as it is", () => {
		const draft = newDraft(options.modules);
		const body = dailyBody({ draft, from: null, start: draft, ...NO_DATES });
		expect(dailyProblem(draft, NO_DATES)).toBeNull();
		expect(body.task?.code).toBe("kill");
		expect(dailyContractInputSchema.safeParse(body).success).toBe(true);
	});

	test("an objective nobody touched is kept, also with a new goal", () => {
		const start = savedDraft(saved("pl_upward"), options);
		const draft = {
			...start,
			task: start.task && { ...start.task, goal: "30" },
		};
		const body = dailyBody({ draft, from: ID, start, ...NO_DATES });
		expect(body).toMatchObject({
			goal: 30,
			plusOnly: true,
			ruleFrom: ID,
			task: null,
		});
		expect(body.pay).toEqual({ battlepassXp: 5, gems: 10, xp: 100 });
	});

	test("a group contract is for everyone, not only for Titan+", () => {
		const start = savedDraft(saved("pl_upward"), options);
		const draft = { ...start, scope: "server" as const };
		const body = dailyBody({ draft, from: ID, start, ...NO_DATES });
		expect(body).toMatchObject({ plusOnly: false, scope: "server" });
		expect(dailyContractInputSchema.safeParse(body).success).toBe(true);
		expect(
			dailyContractInputSchema.safeParse({ ...body, plusOnly: true }).success
		).toBe(false);
	});

	test("a rarity goes back as it was saved, but never for a group (#193)", () => {
		const start = savedDraft(
			{ ...saved("pl_upward"), hard: false, rarity: "Epic" },
			options
		);
		const sent = (scope: "player" | "server") =>
			dailyBody({
				draft: { ...start, scope },
				from: ID,
				start,
				...NO_DATES,
			});
		expect(sent("player")).toMatchObject({ hard: false, rarity: "Epic" });
		expect(sent("server").rarity).toBeNull();
		expect(dailyContractInputSchema.safeParse(sent("server")).success).toBe(
			true
		);
	});

	test("another class sends the whole objective", () => {
		const start = savedDraft(saved("pl_upward"), options);
		const task = start.task && { ...start.task, classes: ["medic" as const] };
		const draft = { ...start, task };
		const body = dailyBody({ draft, from: ID, start, ...NO_DATES });
		expect(body.task).toMatchObject({
			classes: ["medic"],
			code: "kill",
			maps: ["pl_upward"],
		});
	});

	test("a map the pickers no longer offer is not dropped in silence", () => {
		const start = savedDraft(saved("pl_gone"), options);
		expect(start.task).toBeNull();
		const body = dailyBody({ draft: start, from: ID, start, ...NO_DATES });
		expect(body).toMatchObject({ goal: 25, ruleFrom: ID, task: null });
	});
});

describe("time limit (#349)", () => {
	const draft = newDraft(options.modules);
	const sent = (timeLimitHours: string) => {
		const typed = { ...draft, timeLimitHours };
		const body = dailyBody({
			draft: typed,
			from: null,
			start: draft,
			...NO_DATES,
		});
		return body.timeLimitHours;
	};

	test("an empty field is no limit", () => {
		expect(sent("")).toBeNull();
		expect(sent("24")).toBe(24);
		const stored = { ...saved("pl_upward"), timeLimitHours: 24 };
		expect(savedDraft(stored, options).timeLimitHours).toBe("24");
		expect(savedDraft(saved("pl_upward"), options).timeLimitHours).toBe("");
	});

	test("is 1 to 720 hours", () => {
		const problem = (timeLimitHours: string) =>
			dailyProblem({ ...draft, timeLimitHours }, NO_DATES);
		const words = "Time limit: 1 to 720 hours, or empty for none.";
		expect(problem("1")).toBeNull();
		expect(problem("720")).toBeNull();
		expect(problem("0")).toBe(words);
		expect(problem("721")).toBe(words);
		expect(problem("9999999999")).toBe(words);
	});
});

describe("dailyProblem", () => {
	const draft = newDraft(options.modules);

	test("a reward of its own needs XP or gems", () => {
		const own = { ...draft, ownReward: true };
		expect(dailyProblem(own, NO_DATES)).toBe("Reward: give XP or gems.");
		expect(dailyProblem({ ...own, xp: "50" }, NO_DATES)).toBeNull();
		expect(dailyProblem({ ...own, gems: "1001" }, NO_DATES)).toBe(
			"Reward: at most 1,000 gems."
		);
	});

	test("the end comes after the start", () => {
		const dates = {
			endsAt: "2026-12-01T00:00:00.000Z",
			startsAt: "2026-12-02T00:00:00.000Z",
		};
		expect(dailyProblem(draft, dates)).toBe("The end must be after the start.");
	});
});

describe("blankTask", () => {
	test("starts with an objective the game offers", () => {
		expect(blankTask([module("assist")])?.code).toBe("assist");
		expect(blankTask([])).toBeNull();
	});
});
