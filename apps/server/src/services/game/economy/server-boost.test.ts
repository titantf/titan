// A boosted server (#429) in the boost engine: the XP of its level, one line of `!boosts`
// shared with an event. Pure, no database; the reads are tested in
// routes/servers/boosts.routes.test.ts.
import { describe, expect, test } from "bun:test";

import {
	eventFlag,
	type ServerBoostState,
	XP_BONUS_PCT,
	xpBonusPct,
} from "./boosts";

const state: ServerBoostState = {
	at: 0,
	gemsEvent: "",
	humans: 10,
	isMvM: false,
	raid: { active: false, gamemode: "" },
	sponsor: null,
	xpEvent: "",
};
const boosted = { ...state, serverBoost: { endsAt: 1, pct: 20 } };

const pct = (s: ServerBoostState) =>
	xpBonusPct({
		local: { hour: 14, month: 3, timeZone: "UTC", weekday: "Tuesday" },
		name: "x",
		sessionSeconds: 0,
		state: s,
		userId: "u",
	});

describe("server boost (#429)", () => {
	test("adds 20%, the same as a Party Pack, and adds to other boosts", () => {
		expect(XP_BONUS_PCT.serverBoost).toBe(20);
		expect(XP_BONUS_PCT.serverBoost).toBe(XP_BONUS_PCT.partyPack);
		expect(pct(state)).toBe(0);
		expect(pct({ ...state, serverBoost: null })).toBe(0);
		expect(pct(boosted)).toBe(20);
		expect(pct({ ...boosted, xpEvent: "Summer", xpEventPct: 50 })).toBe(70);
	});

	test("a higher level gives its own percentage (#6311)", () => {
		const level3 = { ...state, serverBoost: { endsAt: 1, pct: 30 } };
		expect(pct(level3)).toBe(30);
		expect(eventFlag(level3)).toEqual({
			active: true,
			bonusPct: 30,
			name: "Server boost",
		});
	});

	test("!boosts names it, alone or together with an event", () => {
		expect(eventFlag(state)).toEqual({
			active: false,
			bonusPct: XP_BONUS_PCT.event,
			name: "Event",
		});
		expect(eventFlag({ ...state, xpEvent: "Summer", xpEventPct: 50 })).toEqual({
			active: true,
			bonusPct: 50,
			name: "Event: Summer",
		});
		expect(eventFlag(boosted)).toEqual({
			active: true,
			bonusPct: 20,
			name: "Server boost",
		});
		expect(
			eventFlag({ ...boosted, xpEvent: "Summer", xpEventPct: 50 })
		).toEqual({
			active: true,
			bonusPct: 70,
			name: "Server boost + Event: Summer",
		});
	});

	test("!boosts names a Party Pack (#1065) with the bonus it pays", () => {
		const partyPack = { expiresAt: 1, name: "Bob", steamId: "s" };
		expect(eventFlag({ ...state, partyPack })).toEqual({
			active: true,
			bonusPct: 20,
			name: "Party Pack",
		});
		const all = { ...boosted, partyPack, xpEvent: "Summer", xpEventPct: 50 };
		expect(eventFlag(all)).toEqual({
			active: true,
			bonusPct: 90,
			name: "Server boost + Party Pack + Event: Summer",
		});
		expect(eventFlag(all).bonusPct).toBe(pct(all));
	});

	test("a long event name still fits the plugin's 64 bytes", () => {
		const flag = eventFlag({ ...boosted, xpEvent: "x".repeat(80) });
		expect(flag.name).toHaveLength(63);
	});
});
