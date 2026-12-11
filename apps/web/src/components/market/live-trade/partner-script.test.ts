/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { Sim } from "./partner-script";
import { act, advance, buildTimeline } from "./partner-script";
import type { SampleState } from "./sample-trade";
import { SAMPLE_STATES, sampleTrade } from "./sample-trade";
import type { Phase } from "./trade-machine";
import { findSwaps } from "./trade-safety";

const NOW = Date.UTC(2026, 10, 30, 12);
const CAST = {
	credits: 250,
	items: ["a", "b", "c"] as [string, string, string],
};

/** Runs the preview clock from `sim.now` for `ms`, 250 ms a step. */
function run(
	sample: ReturnType<typeof sampleTrade>,
	sim: Sim,
	ms: number
): Sim {
	let next = sim;
	for (let t = 250; t <= ms; t += 250) {
		next = advance(next, sim.now + t, sample.script);
	}
	return next;
}

describe("buildTimeline", () => {
	test("the same seed gives the same script, another seed another", () => {
		expect(buildTimeline(7, CAST)).toEqual(buildTimeline(7, CAST));
		expect(buildTimeline(7, CAST)).not.toEqual(buildTimeline(8, CAST));
	});

	test("steps come in order: add, take back, replace, add credits", () => {
		const steps = buildTimeline(3, CAST);
		const times = steps.map((s) => s.at);
		expect(times).toEqual([...times].sort((a, b) => a - b));
		const moves = steps.flatMap(({ step }) =>
			step.do === "add" || step.do === "remove"
				? [`${step.do} ${step.itemId}`]
				: []
		);
		expect(moves).toEqual(["add a", "add b", "remove b", "add c"]);
	});
});

describe("sample states", () => {
	const PHASES: Record<SampleState, Phase | null> = {
		cancelled: "ended",
		cleared: "open",
		confirm: "review",
		declined: "ended",
		done: "completed",
		empty: "open",
		expired: "ended",
		gone: "ended",
		incoming: "invited",
		"item-gone": "ended",
		left: "open",
		play: "invited",
		ready: "open",
		review: "review",
		"signed-out": null,
		start: null,
		swap: "open",
		table: "open",
		timeout: "ended",
		uneven: "open",
		waiting: "invited",
	};

	test.each(SAMPLE_STATES)("%s builds through the state machine", (state) => {
		const { sim } = sampleTrade(NOW, state);
		expect(sim.trade?.phase ?? null).toBe(PHASES[state]);
	});

	test("each ending has its own reason", () => {
		const reason = (state: SampleState) =>
			sampleTrade(NOW, state).sim.trade?.end?.reason;
		expect(reason("declined")).toBe("declined");
		expect(reason("expired")).toBe("invite_expired");
		expect(reason("cancelled")).toBe("cancelled");
		expect(reason("gone")).toBe("gone");
		expect(reason("timeout")).toBe("timed_out");
		expect(reason("item-gone")).toBe("item_unavailable");
	});

	test("the invited viewer sits on BLU", () => {
		expect(sampleTrade(NOW, "incoming").session.you).toBe("blu");
		expect(sampleTrade(NOW, "table").session.you).toBe("red");
	});
});

describe("the scripted player", () => {
	test("accepts, plays the timeline, then presses Ready", () => {
		const sample = sampleTrade(NOW, "play");
		const sim = run(sample, sample.sim, 30_000);
		const them = sim.trade?.sides.blu;
		expect(sim.trade?.phase).toBe("open");
		expect(them?.items).toEqual(["p-show", "p-respawn"]);
		expect(them?.credits).toBe(250);
		expect(them?.ready).toBe(true);
		expect(sim.messages.length).toBe(3);
	});

	test("confirms after the countdown once the viewer is ready too", () => {
		const sample = sampleTrade(NOW, "play");
		let sim = run(sample, sample.sim, 30_000);
		const version = sim.trade?.version ?? 0;
		sim = act(sim, { seat: "red", type: "ready", version }, sample.script.ctx);
		expect(sim.trade?.phase).toBe("review");
		sim = run(sample, sim, 8000);
		expect(sim.trade?.sides.blu.confirmed).toBe(true);
		sim = act(
			sim,
			{ seat: "red", type: "confirm", version },
			sample.script.ctx
		);
		expect(sim.trade?.phase).toBe("completed");
	});

	test("readies again after the viewer changes the table", () => {
		const sample = sampleTrade(NOW, "play");
		let sim = run(sample, sample.sim, 30_000);
		sim = act(
			sim,
			{ itemId: "v-crown", seat: "red", type: "add_item" },
			sample.script.ctx
		);
		expect(sim.trade?.sides.blu.ready).toBe(false);
		sim = run(sample, sim, 5000);
		expect(sim.trade?.sides.blu.ready).toBe(true);
	});

	test("quick-switch demo: swaps a look-alike in after the viewer's Ready", () => {
		const sample = sampleTrade(NOW, "swap");
		let sim = run(sample, sample.sim, 10_000);
		// They wait for the viewer.
		expect(sim.trade?.sides.blu.ready).toBe(false);
		const version = sim.trade?.version ?? 0;
		sim = act(sim, { seat: "red", type: "ready", version }, sample.script.ctx);
		sim = run(sample, sim, 3000);
		const { trade } = sim;
		expect(trade?.sides.red.ready).toBe(false);
		expect(trade?.sides.blu.items).toContain("p-show-rare");
		const saw = trade?.sides.red.sawAtReady;
		expect(
			saw && trade ? findSwaps(saw, trade.sides.blu, sample.session.items) : []
		).toEqual([
			{
				added: "p-show-rare",
				drop: 936,
				reason: "same_name",
				removed: "p-show",
			},
		]);
	});

	test("an unanswered invite expires for the invited viewer", () => {
		const sample = sampleTrade(NOW, "incoming");
		const sim = run(sample, sample.sim, 60_000);
		expect(sim.trade?.end?.reason).toBe("invite_expired");
	});
});
