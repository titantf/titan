// The summary an event transaction attempt writes onto its `GameEvent` row
// (./event-ctx.ts#attemptRecord).
import { describe, expect, test } from "bun:test";

import type { SectionName } from "@hype/game-contract";
import type { AttemptState } from "./event-ctx";
import { attemptRecord } from "./event-ctx";

const attempt = (over: Partial<AttemptState> = {}): AttemptState => ({
	afterCommit: [],
	extra: {},
	hot: new Map(),
	meter: {} as AttemptState["meter"],
	notices: [],
	touched: new Map(),
	...over,
});

describe("attemptRecord", () => {
	test("an attempt that announced nothing leaves the optional fields out", () => {
		const rec = attemptRecord(attempt(), { ok: true }, performance.now());
		expect(rec).toMatchObject({
			clamped: undefined,
			extra: undefined,
			hotSections: undefined,
			notices: undefined,
			result: { ok: true },
			touched: undefined,
		});
		expect(rec.durationMs).toBeGreaterThanOrEqual(0);
	});

	test("records touched and hot-only sections, notices, clamped and audit fields", () => {
		const notice = { data: {}, eventId: "i:1", kind: "k", steamId: "a" };
		const rec = attemptRecord(
			attempt({
				extra: { clamped: 1, reason: "cap" },
				hot: new Map([["a", { "bounty.openCents": "5" }]]),
				notices: [notice],
				touched: new Map([
					["a", new Set<SectionName>(["wallet" as SectionName, "battlepass"])],
				]),
			}),
			null,
			performance.now()
		);
		expect(rec.clamped).toBe(true);
		expect(rec.extra).toEqual({ reason: "cap" });
		expect(rec.touched).toEqual([
			{ sections: ["battlepass", "wallet"], steamId: "a" },
		]);
		expect(rec.hotSections).toEqual([{ sections: ["bounty"], steamId: "a" }]);
		expect(rec.notices).toEqual([notice]);
	});
});
