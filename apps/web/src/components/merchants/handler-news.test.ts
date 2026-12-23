import { describe, expect, test } from "bun:test";
import type {
	CommunityOverview,
	CommunityWeek,
	Hub,
	HubChallenge,
	HubSet,
} from "@hype/contracts/challenges";
import { merchantById } from "@hype/contracts/merchants";
import type { RunningTeamContract } from "@hype/contracts/team-contracts";

import { TAB_HREF } from "@/components/contracts-hub/hub-tabs";
import { sampleHub } from "@/components/contracts-hub/sample-hub";
import { communityFact } from "./handler-facts";
import {
	campaignNews,
	communityNews,
	contractsNews,
	dailyNews,
	mineNews,
	teamNews,
	workshopNews,
} from "./handler-news";
import { handlerTopic } from "./handler-topics";
import type { MerchantNews } from "./merchant-events";
import { newsLine } from "./merchant-talk";

const NOW = Date.parse("2026-12-19T12:00:00.000Z");
const HOUR = 3_600_000;
const iso = (offset: number) => new Date(NOW + offset).toISOString();
const eventsOf = (news: readonly MerchantNews[]) => news.map((n) => n.event);

describe("handlerTopic", () => {
	test("every contracts tab and Workshop list has one, other pages none", () => {
		for (const [tab, href] of Object.entries(TAB_HREF)) {
			expect(handlerTopic(href)).toBe(tab as keyof typeof TAB_HREF);
		}
		expect(handlerTopic("/workshop/contracts")).toBe("workshop");
		expect(handlerTopic("/workshop/contracts/mine")).toBe("mine");
		expect(handlerTopic("/contracts")).toBeNull();
		expect(handlerTopic("/workshop/contracts/new")).toBeNull();
	});
});

describe("contractsNews", () => {
	test("visitors hear about a job, then to sign in", () => {
		const hub = sampleHub(NOW, "signed-out");
		const news = contractsNews(hub, new Set());
		expect(news.map((n) => n.event)).toEqual([
			"newContract",
			"signedOut",
			"restock",
		]);
		const [job] = news;
		expect(job?.seen).toBeString();
		expect(job?.values.name).not.toBe("");
		expect(job?.values.reward).not.toBe("");
	});

	test("a contract already told about is not new", () => {
		const hub = sampleHub(NOW, "signed-out");
		const seen = new Set(hub.contracts.map((c) => c.id));
		expect(contractsNews(hub, seen).map((n) => n.event)).toEqual([
			"signedOut",
			"restock",
		]);
	});

	test("a signed-in player hears about his own contracts first", () => {
		const hub = sampleHub(NOW, "busy");
		const news = contractsNews(hub, new Set());
		const events = news.map((n) => n.event);
		expect(events).not.toContain("signedOut");
		expect(events.at(-1)).toBe("restock");
		for (const event of events) {
			expect([
				"claimReady",
				"overdue",
				"deadline",
				"newContract",
				"restock",
			]).toContain(event);
		}
	});
});

describe("dailyNews", () => {
	test("a visitor is asked to sign in", () => {
		expect(eventsOf(dailyNews(sampleHub(NOW, "signed-out")))).toEqual([
			"signedOut",
		]);
	});

	test("the dailies held, then the next drop, nothing of the market", () => {
		const news = dailyNews(sampleHub(NOW, "busy"));
		const events = eventsOf(news);
		expect(events).not.toContain("newContract");
		expect(events).not.toContain("restock");
		const empty = dailyNews(sampleHub(NOW, "empty"));
		expect(empty.map((n) => [n.event, n.values])).toEqual([
			["dailyNext", { time: "2 hours" }],
		]);
	});

	test("full slots wait for no drop; no drop time means go and play", () => {
		const busy = sampleHub(NOW, "busy");
		const full = dailyNews({ ...busy, quests: { ...busy.quests, max: 1 } });
		expect(full.at(-1)?.event).toBe("dailyFull");
		const empty = sampleHub(NOW, "empty");
		const free = dailyNews({ ...empty, quests: { max: 5, nextDropAt: null } });
		expect(eventsOf(free)).toEqual(["dailyPlay"]);
	});
});

const step = (id: string, done: boolean): HubChallenge => ({
	description: null,
	id,
	locked: false,
	name: id,
	owned: true,
	pinned: false,
	points: 10,
	progress: done ? 10 : 0,
	rewards: [],
	status: done ? "completed" : "active",
	unlockAt: "2026-01-01T00:00:00.000Z",
});

const campaign = (
	name: string,
	steps: boolean[],
	patch: Partial<HubSet> = {}
): HubSet => ({
	bonusAvailable: null,
	bonusMine: null,
	buckets: ["active"],
	categoryId: "c",
	challenges: steps.map((done, i) => step(`${name} ${i + 1}`, done)),
	description: "",
	expired: false,
	expiresAt: null,
	hasCode: false,
	host: null,
	id: name,
	lockedBy: [],
	name,
	plusMonths: 0,
	progressPercent: 0,
	rewards: [],
	...patch,
});

const campaigns = (...sets: HubSet[]): Hub => ({
	activeCount: sets.length,
	activeLimit: 10,
	activeWarning: 8,
	categories: [{ banner: "", description: "", id: "c", name: "All", sets }],
	now: iso(0),
});

describe("campaignNews", () => {
	test("a visitor is asked to sign in, no open campaign is said", () => {
		expect(eventsOf(campaignNews(null))).toEqual(["signedOut"]);
		expect(eventsOf(campaignNews(campaigns()))).toEqual(["campaignNone"]);
		const over = campaigns(campaign("Done", [true, true]));
		expect(eventsOf(campaignNews(over))).toEqual(["campaignNone"]);
	});

	test("the open campaign furthest along, and that it ends soon", () => {
		const news = campaignNews(
			campaigns(
				campaign("Fresh", [false, false]),
				campaign("Halfway", [true, true, false], { expiresAt: iso(5 * HOUR) }),
				campaign("Waiting", [true, true, false], { lockedBy: ["Fresh"] })
			)
		);
		expect(news.map((n) => [n.event, n.values])).toEqual([
			["campaignSet", { done: "2", name: "Halfway", total: "3" }],
			["campaignEnds", { name: "Halfway", time: "5 hours" }],
		]);
		const fresh = campaignNews(campaigns(campaign("Fresh", [false])));
		expect(eventsOf(fresh)).toEqual(["campaignNew"]);
	});
});

const week = (patch: Partial<CommunityWeek> = {}): CommunityOverview => ({
	current: {
		challengeName: "Win Waves",
		completedAt: null,
		expiresAt: iso(72 * HOUR),
		goal: 3000,
		id: "w",
		participants: 4,
		percent: 40,
		progress: 1200,
		startedAt: iso(-72 * HOUR),
		status: "active",
		topContributors: [],
		week: 327,
		...patch,
	},
	recent: [],
});

describe("communityNews", () => {
	test("the goal with the time left, then the viewer's part", () => {
		const data = { ...week(), you: { points: 12, rank: 2 } };
		const news = communityNews(communityFact(data), NOW);
		expect(news.map((n) => [n.event, n.values])).toEqual([
			[
				"communityGoal",
				{ goal: "3,000", name: "Win Waves", progress: "1,200", time: "3 days" },
			],
			["communityShare", { points: "12 points" }],
		]);
	});

	test("a goal reached, and no week at all", () => {
		const done = week({ progress: 3000, status: "completed" });
		expect(eventsOf(communityNews(communityFact(done), NOW))).toEqual([
			"communityDone",
		]);
		const none = communityFact({ current: null, recent: [] });
		expect(eventsOf(communityNews(none, NOW))).toEqual(["communityNone"]);
	});
});

const running = (server: string, endsIn: number): RunningTeamContract => ({
	connect: "",
	endsAt: iso(endsIn),
	goal: "Walk the Civilian to the marker",
	kind: "escort",
	reward: { difficulty: "easy", itemPercent: 10, xp: 500 },
	server,
	startedAt: iso(-60_000),
	team: "both",
});

describe("teamNews", () => {
	test("the running contract with the most time left", () => {
		const contracts = [
			running("Over", -1000),
			running("Short", 60_000),
			running("Long", 180_000),
		];
		expect(teamNews({ contracts, now: iso(0) })[0]).toMatchObject({
			event: "teamRunning",
			values: { name: "Civilian escort", server: "Long", time: "3 minutes" },
		});
		const over = teamNews({ contracts: contracts.slice(0, 1), now: iso(0) });
		expect(eventsOf(over)).toEqual(["teamNone"]);
	});
});

describe("the Workshop lists", () => {
	test("the board's first contract and count, or that it is empty", () => {
		const job = { id: "j", name: "Medic", reward: "$1.00 credits" };
		expect(eventsOf(workshopNews({ job, total: 3 }))).toEqual([
			"workshopJob",
			"workshopCount",
			"workshopPost",
		]);
		expect(eventsOf(workshopNews({ job: null, total: 0 }))).toEqual([
			"workshopEmpty",
			"workshopPost",
		]);
		// Filters hide a part of the board: he does not count it.
		expect(eventsOf(workshopNews({ job: null, total: null }))).toEqual([
			"workshopPost",
		]);
	});

	test("the viewer's own live contracts", () => {
		expect(mineNews({ live: 2 })[0]?.values).toEqual({ count: "2" });
		expect(eventsOf(mineNews({ live: 0 }))).toEqual(["mineNone"]);
	});
});

test("every line he says is filled in", () => {
	const all = [
		...dailyNews(sampleHub(NOW, "busy")),
		...contractsNews(sampleHub(NOW, "busy"), new Set()),
		...communityNews(communityFact(week()), NOW),
		...campaignNews(campaigns(campaign("Halfway", [true, false]))),
		...workshopNews({ job: null, total: 3 }),
	];
	for (const news of all) {
		for (const roll of [0, 0.99]) {
			const line = newsLine(merchantById("handler"), news, "", () => roll);
			expect(line).toBeString();
			expect(line).not.toContain("{");
		}
	}
});
