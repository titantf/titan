/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { HubCategory, HubChallenge, HubSet } from "../types";
import {
	type CampaignGroup,
	campaignOf,
	campaignsOf,
	endedEarly,
	endingFirst,
	endWords,
	hidesLinked,
	inShow,
	isWaiting,
	laneOf,
	leftWords,
	playableFirst,
	priceWords,
	SHOW_CHOICES,
	SHOW_LABELS,
	segmentsOf,
	showOf,
	startWords,
	stateWords,
	stepSentence,
	unlockPrice,
	waitWords,
} from "./campaign-model";

const challenge = (name: string, progress = 0): HubChallenge => ({
	description: null,
	id: name,
	locked: false,
	name,
	owned: progress > 0,
	pinned: false,
	points: 10,
	progress,
	rewards: [],
	status: null,
	unlockAt: null,
});

test("a step whose text is only a place or a part says what to do", () => {
	expect(stepSentence("Win a round", "on Act I")).toBe("Win a round on Act I");
	expect(stepSentence("Eliminate Players (IX)", "Stage 9")).toBe(
		"Eliminate Players (IX), stage 9"
	);
	expect(stepSentence("Survive", "Wave 16 - 30")).toBe("Survive, wave 16 - 30");
	expect(stepSentence("Giants", "Kill 4 giants.")).toBe("Kill 4 giants.");
	expect(stepSentence("Reach Merasmus", "")).toBe("Reach Merasmus");
});

const set = (id: string, patch: Partial<HubSet> = {}): HubSet => ({
	bonusAvailable: null,
	bonusMine: null,
	buckets: ["active"],
	categoryId: "c",
	challenges: [],
	description: "",
	expired: false,
	expiresAt: null,
	hasCode: false,
	host: null,
	id,
	lockedBy: [],
	name: id,
	plusMonths: 0,
	progressPercent: 0,
	rewards: [],
	...patch,
});

const category = (sets: HubSet[]): HubCategory => ({
	banner: "",
	description: "",
	id: "c",
	name: "Events",
	sets,
});

/** The campaign of an event, before the player joined the event's server. */
const eventSet = (patch: Partial<HubSet> = {}) =>
	set("gathering", {
		buckets: [],
		challenges: [challenge("Win 10 rounds"), challenge("Kills as Soldier")],
		event: { id: "e", title: "The Gathering" },
		...patch,
	});

/** The campaigns of the page, top to bottom. */
const opened = (groups: CampaignGroup[]) =>
	campaignsOf(playableFirst(groups), "live").map((c) => c.set.id);

describe("a campaign about to end", () => {
	const nowMs = Date.parse("2027-01-01T04:00:00Z");
	const open = { challenges: [challenge("Play")] };
	const names = (groups: CampaignGroup[]) =>
		campaignsOf(playableFirst(endingFirst(groups, nowMs)), "live").map(
			(c) => c.set.id
		);
	const group = (...sets: HubSet[]): CampaignGroup => ({
		category: category(sets),
		sets,
	});
	const newYear = set("new year", {
		...open,
		expiresAt: "2027-01-02T16:00:00.000Z",
	});

	test("leads with its group, the soonest end first", () => {
		const sooner = set("sooner", {
			...open,
			expiresAt: "2027-01-01T10:00:00.000Z",
		});
		expect(
			names([
				group(set("a", open), set("b", open)),
				group(set("c", open), newYear),
				group(sooner),
			])
		).toEqual(["sooner", "new year", "c", "a", "b"]);
	});

	test("stays in its place when it is done or ends much later", () => {
		const done = {
			...newYear,
			challenges: [{ ...challenge("Play", 10), status: "completed" as const }],
		};
		const later = { ...newYear, expiresAt: "2027-02-28T15:59:00.000Z" };
		for (const other of [done, later]) {
			expect(names([group(set("a", open)), group(other)])).toEqual([
				"a",
				"new year",
			]);
		}
	});
});

const statesOf = (s: HubSet) =>
	campaignOf(category([s]), s, "live").steps.map((step) => step.state);

describe("the campaign for new players", () => {
	const names = ["Join the fight", "Make your mark", "Get your first item"];
	const tomorrow = {
		...challenge("Again tomorrow"),
		opensAfterHours: 10,
		opensAt: "2026-12-26T08:00:00.000Z",
	};
	const steps = names.map((name) => challenge(name));

	test("keeps the order staff gave it", () => {
		const own = set("first", {
			challenges: [...steps, tomorrow],
			ownOrder: true,
		});
		const campaign = campaignOf(category([own]), own, "live");
		expect(campaign.ordered).toBe(true);
		expect(campaign.steps.map((step) => step.challenge.name)).toEqual([
			...names,
			"Again tomorrow",
		]);
	});

	test("its last step is locked until the next day", () => {
		const done = steps.map((step) => ({
			...step,
			owned: true,
			progress: 10,
			status: "completed" as const,
		}));
		const own = { ownOrder: true };
		const today = set("first", { ...own, challenges: [...done, tomorrow] });
		expect(statesOf(today).at(-1)).toBe("locked");
		const { opensAt: _, ...open } = tomorrow;
		const next = set("first", { ...own, challenges: [...done, open] });
		expect(statesOf(next).at(-1)).toBe("current");
	});
});

describe("the campaign of an event", () => {
	test("is locked until the player joins the event's server", () => {
		const waiting = eventSet();
		expect(isWaiting(waiting)).toBe(true);
		expect(waitWords(waiting)).toBe("Join the event server to unlock");
		expect(campaignOf(category([waiting]), waiting, "live").locked).toBe(true);
		expect(statesOf(waiting)).toEqual(["locked", "locked"]);
	});

	test("opens every contract at once, in the order the host chose", () => {
		const joined = eventSet({ buckets: ["active"] });
		const campaign = campaignOf(category([joined]), joined, "live");
		expect(campaign.locked).toBe(false);
		expect(campaign.ordered).toBe(false);
		expect(campaign.steps.map((s) => s.challenge.name)).toEqual([
			"Win 10 rounds",
			"Kills as Soldier",
		]);
		expect(statesOf(joined)).not.toContain("locked");
		expect(waitWords(joined)).toBe("");
	});

	test("counts its finished contracts from the left", () => {
		const joined = eventSet({
			buckets: ["active"],
			challenges: [challenge("Win 10 rounds"), challenge("Kills", 10)],
		});
		const campaign = campaignOf(category([joined]), joined, "live");
		expect(segmentsOf(campaign).map((s) => s.done)).toEqual([true, false]);
	});

	test("does not open before a campaign the player can play", () => {
		const open = set("open", { challenges: [challenge("Kills")] });
		const all = category([eventSet(), open]);
		expect(opened([{ category: all, sets: all.sets }])).toEqual([
			"open",
			"gathering",
		]);
	});
});

describe("a campaign with a start date (#1684)", () => {
	const START = "2026-12-30T16:00:00.000Z";
	const locked = (name: string): HubChallenge => ({
		...challenge(name),
		locked: true,
		unlockAt: START,
	});
	const soon = set("new-year", {
		buckets: [],
		challenges: [locked("Party Guest"), locked("Fresh Start")],
		expiresAt: "2027-01-02T16:00:00.000Z",
	});

	test("shows locked, in any order, and nothing to do for it", () => {
		const campaign = campaignOf(category([soon]), soon, "live");
		expect(campaign.locked).toBe(true);
		expect(campaign.ordered).toBe(false);
		expect(statesOf(soon)).toEqual(["locked", "locked"]);
		expect(waitWords(soon)).toBe("");
	});

	test("counts down to its start", () => {
		const at = (iso: string) => startWords(START, Date.parse(iso));
		expect(at("2026-12-24T12:00:00.000Z")).toBe("Starts in 6 d");
		expect(at("2026-12-30T11:00:00.000Z")).toBe("Starts in 5 h");
		expect(at(START)).toBe("Starts now");
	});

	test("does not open before a campaign the player can play", () => {
		const open = set("open", { challenges: [challenge("Kills")] });
		const all = category([soon, open]);
		expect(opened([{ category: all, sets: all.sets }])).toEqual([
			"open",
			"new-year",
		]);
	});
});

describe("the campaigns follow each other (#1860)", () => {
	const steps = { challenges: [challenge("Kills")] };
	const done = { challenges: [challenge("Kills", 10)] };
	const group = (id: string, sets: HubSet[]) => ({
		category: { ...category(sets), id },
		sets,
	});

	test("in the order of the list, one group after the other", () => {
		const groups = [
			group("one", [set("a", steps), set("b", steps)]),
			group("two", [set("c", steps)]),
		];
		expect(opened(groups)).toEqual(["a", "b", "c"]);
	});

	test("the first group to play in leads, the others keep their order", () => {
		const groups = [
			group("waits", [set("a", { ...steps, lockedBy: ["c"] })]),
			group("done", [set("b", done)]),
			group("play", [set("c", done), set("d", steps), set("e", steps)]),
		];
		expect(opened(groups)).toEqual(["d", "e", "c", "a", "b"]);
	});

	test("nothing to play keeps the order", () => {
		const groups = [group("one", [set("a", done)]), group("two", [set("b")])];
		expect(opened(groups)).toEqual(["a", "b"]);
	});

	test("each is drawn as its own kind", () => {
		const ended = set("ended", { buckets: ["expired"], ...steps });
		const waits = set("waits", { ...steps, lockedBy: ["a"] });
		const all = campaignsOf([group("one", [ended, waits])], "all");
		expect(all.map((c) => c.locked)).toEqual([false, true]);
	});
});

describe("a campaign that ended", () => {
	const started = {
		challenges: [challenge("Kills", 4), challenge("Wins", 10)],
	};
	const over = set("over", { ...started, buckets: ["expired"], expired: true });
	const words = (s: HubSet) => leftWords(campaignOf(category([s]), s, "live"));

	test("says it was not finished, not what is left to do", () => {
		expect(words(set("live", started))).toBe("1 step to go");
		expect(words(over)).toBe("Not finished");
		const done = { challenges: [challenge("Wins", 10)] };
		expect(words({ ...over, ...done })).toBe("All steps done");
		expect(words({ ...over, ...done, plusMonths: 1 })).toBe("Bonus earned");
	});

	test("has no step in progress", () => {
		expect(statesOf(set("live", started))).toEqual(["current", "done"]);
		expect(statesOf(over)).toEqual(["next", "done"]);
		expect(stateWords(over, "next")).toBe("not finished");
		expect(stateWords(over, "done")).toBe("done");
		expect(stateWords(set("live", started), "next")).toBe("not started");
	});
});

test("a link to a campaign that its quick filter hides", () => {
	const hub = {
		activeCount: 0,
		activeLimit: 10,
		activeWarning: 8,
		categories: [
			category([
				set("ended", { buckets: ["expired"], expired: true }),
				set("other", { buckets: [] }),
			]),
		],
		now: "2026-12-24T12:00:00.000Z",
	};
	expect(hidesLinked(hub, "ended", "live")).toBe(true);
	expect(hidesLinked(hub, "ended", "expired")).toBe(false);
	expect(hidesLinked(hub, "ended", "all")).toBe(false);
	// Not theirs to see, or gone: the page opens as always.
	expect(hidesLinked(hub, "other", "live")).toBe(false);
	expect(hidesLinked(hub, "gone", "live")).toBe(false);
});

test("a campaign that waits for another one names it", () => {
	const later = set("later", { buckets: ["available"], lockedBy: ["Act I"] });
	expect(isWaiting(later)).toBe(true);
	expect(waitWords(later)).toBe("Opens when you finish Act I");
});

test("the quick filters: All first, and open campaigns are In Progress", () => {
	expect(SHOW_CHOICES.map((choice) => SHOW_LABELS[choice])).toEqual([
		"All",
		"In Progress",
		"Completed",
		"Expired",
	]);
});

test("the quick filter of an address: In Progress unless it names another", () => {
	expect(showOf("live")).toBe("live");
	expect(showOf("expired")).toBe("expired");
	expect(showOf(null)).toBe("live");
	expect(showOf("nonsense")).toBe("live");
	expect(showOf("completed")).toBe("completed");
	expect(showOf("all")).toBe("all");
});

test("All: every campaign, each drawn as its own kind", () => {
	const ended = set("ended", { buckets: ["expired"], expired: true });
	const live = set("live");
	const notTheirs = set("other", { buckets: [] });
	expect(inShow(ended, "live")).toBe(false);
	expect(inShow(ended, "all")).toBe(true);
	expect(inShow(notTheirs, "all")).toBe(false);
	expect(laneOf(ended, "all")).toBe("expired");
	expect(laneOf(live, "all")).toBe("live");
	expect(laneOf(live, "completed")).toBe("completed");
});

test("a campaign the player missed: only a search of All lists it", () => {
	const missed = set("missed", { buckets: [], expired: true });
	expect(inShow(missed, "all")).toBe(false);
	expect(inShow(missed, "all", true)).toBe(true);
	expect(inShow(missed, "live", true)).toBe(false);
	expect(inShow(missed, "expired", true)).toBe(false);
	expect(laneOf(missed, "all")).toBe("expired");
	// One behind an event code stays the event's.
	expect(inShow({ ...missed, hasCode: true }, "all", true)).toBe(false);
	// Not over, and not theirs.
	expect(inShow(set("other", { buckets: [] }), "all", true)).toBe(false);
});

describe("a campaign to unlock with gems (#190, #751)", () => {
	const NOW = Date.parse("2026-12-24T12:00:00.000Z");
	const priced = set("week-12", {
		buckets: ["available"],
		challenges: [challenge("House Call"), challenge("Self Care")],
		freeAt: "2026-12-31T00:00:00.000Z",
		gemPrice: 500,
	});

	test("is locked and asks for its price", () => {
		expect(isWaiting(priced)).toBe(true);
		expect(unlockPrice(priced)).toBe(500);
		expect(waitWords(priced)).toBe("");
		expect(statesOf(priced)).toEqual(["locked", "locked"]);
		expect(priceWords(priced, 500, NOW)).toBe("500 gems, free in 6 d");
	});

	test("one that never gets free says the price only", () => {
		const act = set("act-1", { freeAt: null, gemPrice: 2000 });
		expect(priceWords(act, 2000, NOW)).toBe("2,000 gems");
	});

	test("the campaigns to finish first come before the price", () => {
		const act = set("act-2", { gemPrice: 2000, lockedBy: ["Act I"] });
		expect(unlockPrice(act)).toBeNull();
		expect(waitWords(act)).toBe("Opens when you finish Act I");
	});

	test("with no price it is open", () => {
		const mine = set("mine", { challenges: [challenge("House Call")] });
		expect(unlockPrice(mine)).toBeNull();
		expect(isWaiting(mine)).toBe(false);
	});
});

test("a campaign whose steps can't be played any more has ended (titan#2000)", () => {
	const now = Date.parse("2026-12-25T00:00:00Z");
	const past = "2026-12-24T00:00:00Z";
	const next = "2026-12-27T00:00:00Z";
	expect(endedEarly({ expired: true, expiresAt: null }, now)).toBe(true);
	expect(endedEarly({ expired: true, expiresAt: next }, now)).toBe(true);
	expect(endedEarly({ expired: true, expiresAt: past }, now)).toBe(false);
	expect(endedEarly({ expired: false, expiresAt: null }, now)).toBe(false);
	expect(endWords(past, now)).toBe("Ended");
	expect(endWords(next, now)).toStartWith("Ends in ");
});
