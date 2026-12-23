// Every job of the pool, every guild contract and every goal an ended theme
// can bring (#853, #1411) can go up in game: its counter is a LAW code a titan
// plugin sends. Also what the pool must offer: enough jobs, for every class
// and every mode the servers run, with no job twice.
import { expect, test } from "bun:test";

import { THEME_GOALS } from "../../apps/server/src/services/challenges/theme-goals";
import {
	GUILD_JOBS,
	POOL_JOBS,
} from "../../apps/server/src/services/game/challenges-contracts/job-pool/index";
import { NEW_MACHINE_ATTACKS_JOBS } from "../../apps/server/src/services/game/challenges-contracts/job-pool/machine-attacks-jobs";
import type { JobSeed } from "../../apps/server/src/services/game/challenges-contracts/job-pool/seed-kit";
import { sent } from "./sent-law-codes";

const CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
];
const ALL = [...POOL_JOBS, ...GUILD_JOBS];

/** What a job asks for, in one string: two jobs must never share it. */
const goalsOf = (job: JobSeed) =>
	job.tasks
		.map((t) => [t.module, t.goal, t.map, t.parameters].join("|"))
		.sort()
		.join(" + ");

test("every goal uses a counter a plugin sends", () => {
	const dead = ALL.flatMap((job) =>
		job.tasks
			.filter((t) => !sent.has(t.module))
			.map((t) => `${job.name}: ${t.module}`)
	);
	expect(dead).toEqual([]);
	expect(Object.keys(THEME_GOALS).filter((code) => !sent.has(code))).toEqual(
		[]
	);
});

test("at least 100 jobs, each with its own name and its own goals", () => {
	expect(POOL_JOBS.length).toBeGreaterThanOrEqual(100);
	expect(GUILD_JOBS.length).toBeGreaterThanOrEqual(15);
	expect(new Set(ALL.map((job) => job.name)).size).toBe(ALL.length);
	expect(new Set(ALL.map(goalsOf)).size).toBe(ALL.length);
	for (const job of ALL) {
		expect(job.tasks.length, job.name).toBeGreaterThan(0);
		expect(job.tasks.length, job.name).toBeLessThanOrEqual(10);
		for (const t of job.tasks) {
			expect(t.description.length, job.name).toBeLessThanOrEqual(200);
			expect(t.description, job.name).not.toContain("#");
		}
	}
});

test("the pool has jobs for every class, the modes Titan runs and support play", () => {
	const jobsWith = (word: string) =>
		POOL_JOBS.filter((job) =>
			job.tasks.some((t) =>
				`${t.parameters ?? ""} ${t.map ?? ""}`.includes(word)
			)
		).length;
	for (const cls of CLASSES) {
		expect(jobsWith(`${cls}!SELF`), cls).toBeGreaterThanOrEqual(5);
	}
	for (const map of ["orange", "mvm_*", "mvm_ma_ep"]) {
		expect(jobsWith(map), map).toBeGreaterThanOrEqual(5);
	}
	const support = POOL_JOBS.filter((job) =>
		job.tasks.some((t) => ["assist", "extinguish", "heal"].includes(t.module))
	);
	expect(support.length).toBeGreaterThanOrEqual(5);
});

test("every Machine Attacks job of #1482 counts on episode maps only", () => {
	const elsewhere = NEW_MACHINE_ATTACKS_JOBS.filter((job) =>
		job.tasks.some((t) => !t.map?.startsWith("mvm_ma_ep"))
	);
	expect(elsewhere).toEqual([]);
});

test("guild contracts are the only ones with guild stars", () => {
	expect(GUILD_JOBS.every((job) => job.level === 4)).toBe(true);
	expect(POOL_JOBS.some((job) => job.level === 4)).toBe(false);
});
