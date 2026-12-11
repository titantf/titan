// Job failure alerts: Discord webhook, debounced per job, re-armed on success.
// The shared (JobRun-backed) claim is tested in jobs.test.ts; here an
// in-memory claim with the same contract.
import { describe, expect, test } from "bun:test";

import { alertJobFailure, JOB_ALERT_WINDOW_MS } from "./alert";

const memoryClaim = () => {
	const last = new Map<string, number>();
	return {
		claim: (job: string, kind: string, now: number) => {
			const key = `${job}:${kind}`;
			const previous = last.get(key);
			if (previous !== undefined && now - previous < JOB_ALERT_WINDOW_MS) {
				return Promise.resolve(false);
			}
			last.set(key, now);
			return Promise.resolve(true);
		},
		clear: (job: string) => last.delete(`${job}:failure`),
	};
};

const URL = "https://discord.com/api/webhooks/123/abc-DEF";

const recorder = () => {
	const bodies: { embeds: { title: string; description: string }[] }[] = [];
	const fetchImpl = ((_url: string, init: RequestInit) => {
		bodies.push(JSON.parse(String(init.body)));
		return Promise.resolve(new Response(null, { status: 204 }));
	}) as unknown as typeof fetch;
	return { bodies, fetchImpl };
};

const failure = (job: string) => ({
	error: "boom",
	host: "api-1:42",
	job,
	trigger: "cron",
});

describe("alertJobFailure", () => {
	test("posts once per job per window and again after a success", async () => {
		const { bodies, fetchImpl } = recorder();
		const memory = memoryClaim();
		const { claim } = memory;
		const t0 = 1_000_000;
		expect(
			await alertJobFailure(failure("draw-x"), {
				claim,
				fetchImpl,
				now: t0,
				url: URL,
			})
		).toBe(true);
		expect(
			await alertJobFailure(failure("draw-x"), {
				claim,
				fetchImpl,
				now: t0 + 60_000,
				url: URL,
			})
		).toBe(false);
		// Another job is not debounced by the first one.
		expect(
			await alertJobFailure(failure("draw-y"), {
				claim,
				fetchImpl,
				now: t0,
				url: URL,
			})
		).toBe(true);
		expect(
			await alertJobFailure(failure("draw-x"), {
				claim,
				fetchImpl,
				now: t0 + JOB_ALERT_WINDOW_MS,
				url: URL,
			})
		).toBe(true);
		memory.clear("draw-x");
		expect(
			await alertJobFailure(failure("draw-x"), {
				claim,
				fetchImpl,
				now: t0 + JOB_ALERT_WINDOW_MS + 1,
				url: URL,
			})
		).toBe(true);
		expect(bodies).toHaveLength(4);
		expect(bodies[0]?.embeds[0]?.title).toBe("Job failed: draw-x");
		expect(bodies[0]?.embeds[0]?.description).toContain("boom");
	});

	test("does nothing without a Discord webhook URL", async () => {
		const { bodies, fetchImpl } = recorder();
		expect(
			await alertJobFailure(failure("draw-z"), { fetchImpl, url: undefined })
		).toBe(false);
		expect(
			await alertJobFailure(failure("draw-z"), {
				fetchImpl,
				url: "https://evil.example/hook",
			})
		).toBe(false);
		expect(bodies).toHaveLength(0);
	});
});
