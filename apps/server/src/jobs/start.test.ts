// bun test apps/server/src/jobs/start.test.ts
// The jobs of a deploy start a few at a time (./start.ts), not all at once.
import { describe, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { runStartJobs, START_RUNS_AT_ONCE } from "./start";

const JOBS = Array.from({ length: 30 }, (_, i) => ({
	name: `job-${i}`,
	runOnStart: i % 3 !== 0,
}));
const STARTS = JOBS.filter((job) => job.runOnStart).map((job) => job.name);

describe("runs at the start of the server", () => {
	test("each start job runs once, in order, and only a few together", async () => {
		const ran: string[] = [];
		let running = 0;
		let most = 0;
		await runStartJobs(JOBS, async ({ name }) => {
			ran.push(name);
			running += 1;
			most = Math.max(most, running);
			await sleep(2);
			running -= 1;
		});
		expect(ran).toEqual(STARTS);
		expect(most).toBe(START_RUNS_AT_ONCE);
		expect(running).toBe(0);
	});

	test("one long run holds up nobody else", async () => {
		const long = Promise.withResolvers<void>();
		const ended: string[] = [];
		const all = runStartJobs(JOBS, async ({ name }) => {
			if (name === STARTS[0]) {
				await long.promise;
			}
			ended.push(name);
			if (ended.length === STARTS.length - 1) {
				long.resolve();
			}
		});
		await all;
		expect(ended.at(-1)).toBe(STARTS[0]);
		expect(ended).toHaveLength(STARTS.length);
	});

	test("a run that fails does not stop the others", async () => {
		const ran: string[] = [];
		await runStartJobs(JOBS, ({ name }) => {
			ran.push(name);
			return Promise.reject(new Error("start failed"));
		});
		expect(ran).toEqual(STARTS);
	});
});
