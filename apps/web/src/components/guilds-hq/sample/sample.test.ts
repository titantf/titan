/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { medalFor, weekScore } from "@hype/contracts/guilds-rules";
import { ago, contractSentence, leadLine, ordinal } from "../words";
import { pick, pin, play } from "./sample-actions";
import { sampleBoard } from "./sample-guilds";
import { HQ_STATES, sampleHq } from "./sample-hq";
import { sampleResults } from "./sample-results";

const NOW = Date.UTC(2026, 11, 1, 10);

describe("sample HQ", () => {
	test("is the same for the same clock (server and browser agree)", () => {
		for (const state of HQ_STATES) {
			expect(sampleHq(NOW, state)).toEqual(sampleHq(NOW, state));
		}
	});

	test("the guild score is the members' best 15", () => {
		const { hq } = sampleHq(NOW, "member");
		expect(hq.standing?.score).toBe(
			weekScore(hq.members.map((m) => m.week.points)).score
		);
		expect(hq.rival?.ourScore).toBe(hq.standing?.score);
	});

	test("each state shows what it is for", () => {
		const medal = (state: (typeof HQ_STATES)[number], id: string) => {
			const c = sampleHq(NOW, state).hq.contracts.find((x) => x.id === id);
			return c ? medalFor(c.progress, c.goal) : undefined;
		};
		expect(medal("member", "hold-the-line")).toBe("bronze");
		expect(medal("member", "squad-hours")).toBe("silver");
		expect(medal("gold", "hold-the-line")).toBe("gold");
		expect(medal("bad", "hold-the-line")).toBeNull();
		expect(sampleHq(NOW, "officer").hq.offer?.options).toHaveLength(3);
		expect(sampleHq(NOW, "member").hq.offer).toBeNull();
		const fresh = sampleHq(NOW, "new").hq;
		expect(fresh.members).toHaveLength(3);
		expect(fresh.rival).toBeNull();
		expect(fresh.trophies).toEqual([]);
		// A new guild's goals are sized for five.
		expect(fresh.contracts[0]?.goal).toBe(100);
	});

	test("an hour of play moves the bars, the points and the log", () => {
		const before = sampleHq(NOW, "member");
		const { next } = play(before);
		const bar = (s: typeof before) =>
			s.hq.contracts.find((c) => c.id === "hold-the-line")?.progress ?? 0;
		// Mika is at the cap already: of 3 + 2 + 3 + 4 added, only 10 count.
		expect(bar(next) - bar(before)).toBe(10);
		expect(next.hq.standing?.score).toBe(
			(before.hq.standing?.score ?? 0) + 440
		);
		expect(next.hq.activity[0]?.kind).toBe("added");
		expect(next.hq.activity.length).toBeLessThanOrEqual(8);
	});

	test("playing on reaches a medal and says so once", () => {
		let sample = sampleHq(NOW, "member");
		const reached: string[] = [];
		for (let hour = 0; hour < 12; hour += 1) {
			const step = play(sample);
			sample = step.next;
			reached.push(...step.medals.map((m) => `${m.contract}:${m.medal}`));
		}
		expect(reached).toContain("Hold the Line:silver");
		expect(new Set(reached).size).toBe(reached.length);
		// However long the viewer plays, their share stops at the cap.
		for (let hour = 0; hour < 30; hour += 1) {
			sample = play(sample).next;
		}
		const line = sample.hq.contracts.find((c) => c.id === "hold-the-line");
		expect(line?.mine?.counted).toBe(line?.cap);
		expect(line?.mine?.raw).toBeGreaterThan(line?.cap ?? 0);
	});

	test("an officer's pick becomes the third contract and closes the offer", () => {
		const picked = pick(sampleHq(NOW, "officer"), "dodge-this");
		const weekly = picked.hq.contracts.filter((c) => c.slot === "weekly");
		expect(weekly.map((c) => c.id)).toEqual([
			"hold-the-line",
			"heavy-hitters",
			"dodge-this",
		]);
		expect(picked.hq.offer).toBeNull();
		expect(weekly[2]?.progress).toBe(0);
		expect(pick(picked, "long-haul")).toBe(picked);
	});

	test("one contract is pinned at a time", () => {
		const pinned = pin(sampleHq(NOW, "member"), "heavy-hitters", true);
		expect(
			pinned.hq.contracts.filter((c) => c.pinned).map((c) => c.id)
		).toEqual(["heavy-hitters"]);
	});
});

describe("sample board and results", () => {
	test("positions run 1 to 24 without gaps, own guild found", () => {
		const board = sampleBoard("week", { inGuild: true });
		expect(board.rows.map((r) => r.position)).toEqual(
			Array.from({ length: 24 }, (_, i) => i + 1)
		);
		expect(board.mine?.position).toBe(12);
		expect(sampleBoard("week", { inGuild: false }).mine).toBeNull();
	});

	test("the recap pays only the contracts where the minimum was met", () => {
		const results = sampleResults(NOW);
		const missed = results.rewards.filter((l) => !l.earned);
		expect(missed.map((l) => l.id)).toEqual(["long-haul"]);
		expect(results.rewards.map((l) => l.medal)).toEqual([
			"gold",
			"silver",
			"bronze",
		]);
	});
});

describe("words", () => {
	test("contract sentences", () => {
		expect(contractSentence({ goal: 300, metric: "rounds-won" })).toBe(
			"Win 300 rounds"
		);
		expect(contractSentence({ goal: 3_000_000, metric: "damage" })).toBe(
			"Deal 3,000,000 damage"
		);
	});

	test("ordinals, time ago and the rival line", () => {
		expect([1, 2, 3, 4, 11, 12, 13, 22].map(ordinal)).toEqual([
			"1st",
			"2nd",
			"3rd",
			"4th",
			"11th",
			"12th",
			"13th",
			"22nd",
		]);
		const now = "2026-12-02T14:00:00.000Z";
		expect(ago("2026-12-02T13:48:00.000Z", now)).toBe("12 min ago");
		expect(ago("2026-12-02T11:00:00.000Z", now)).toBe("3 h ago");
		expect(ago("2026-11-30T13:00:00.000Z", now)).toBe("2 d ago");
		expect(ago(now, now)).toBe("now");
		expect(leadLine(42_800, 41_150)).toBe("You lead by 1,650");
		expect(leadLine(100, 500)).toBe("Behind by 400");
		expect(leadLine(5, 5)).toBe("Level");
	});
});
