/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { EventCampaignForEdit } from "@hype/contracts/event-campaign";
import {
	EVENT_CAMPAIGN_LIMITS,
	eventCampaignInputSchema,
} from "@hype/contracts/event-campaign";
import type { PastEventContracts } from "@hype/contracts/events";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import type { PickedReward } from "@/components/challenges/factory/reward-items";
import { newTask } from "@/components/player-contracts/designer/draft";
import { playersPaid } from "@/components/player-contracts/designer/reward-draft";
import { CONTRACT_TEMPLATES } from "@/components/player-contracts/designer/templates";

import {
	blankContract,
	type CampaignDraft,
	campaignDraft,
	campaignHours,
	campaignInput,
	campaignPicks,
	campaignProblem,
	contractTitle,
	movedContract,
	newContract,
	withContracts,
	withPastEvent,
	withTemplate,
} from "./event-campaign-draft";

const ITEM = "64b000000000000000000001";
const NUMBERED = /^\d+\./;
const LIMITS = { hours: 2, serverIp: "titan.example:27015" };

const KILLS = {
	classes: [],
	code: "kill",
	gamemodes: [],
	goal: 20,
	killTypes: [],
	maps: [],
	mapTypes: [],
	servers: [],
	teams: [],
	weaponGroups: [],
	weapons: [],
} satisfies NonNullable<EventCampaignForEdit["contracts"][number]["task"]>;

const REWARD = {
	description: "",
	image: "",
	itemId: ITEM,
	label: "3 Unique Key",
	legacyItemId: 7,
	name: "Key",
	quality: "Unique",
	quantity: 3,
	type: "Tool",
};

const SAVED: EventCampaignForEdit = {
	contracts: [{ id: "c1", name: "", rewards: [REWARD], task: KILLS }],
	description: "Win it",
	finish: { count: 0, rewards: [] },
	held: [],
	image: "",
	name: "The Gathering",
	players: 0,
	rewardsLocked: false,
	started: false,
};

const OPTIONS = {
	gamemodes: [],
	maps: ["pl_upward"],
	modules: [{ code: "kill", gamemodes: [], label: "Kills" }],
	servers: [],
} as unknown as PlayerContractOptions;

const load = (saved: EventCampaignForEdit = SAVED): CampaignDraft => {
	const draft = campaignDraft(saved);
	if (!draft) {
		throw new Error("fixture");
	}
	return draft;
};

const picked = (id: string, quantity = 1): PickedReward => ({
	item: {
		id,
		image: "",
		legacyItemId: null,
		name: "Key",
		quality: "Unique",
		type: "Tool",
	},
	quantity,
});

describe("campaignInput", () => {
	test("sends nothing when nothing changed", () => {
		const saved = load();
		expect(campaignInput(saved, saved, "Event")).toBeUndefined();
		expect(campaignInput(null, null, "Event")).toBeUndefined();
	});

	test("takes the campaign off, also with its last contract", () => {
		const saved = load();
		expect(campaignInput(null, saved, "Event")).toBeNull();
		const empty = { ...saved, contracts: [] };
		expect(campaignInput(empty, saved, "Event")).toBeNull();
		expect(campaignInput(empty, null, "Event")).toBeUndefined();
	});

	test("a new name goes without the contracts and rewards", () => {
		const saved = load();
		expect(campaignInput({ ...saved, name: " Finals " }, saved, "E")).toEqual({
			description: "Win it",
			image: "",
			name: "Finals",
		});
	});

	test("a changed contract sends the whole plan, as the API takes it", () => {
		const saved = load();
		const next = withContracts(saved, [
			newContract(newTask(), { name: "Frags", rewards: [picked(ITEM, 2)] }),
		]);
		const body = campaignInput(next, saved, "Event");
		expect(body?.plan?.contracts.map((c) => [c.name, c.rewards])).toEqual([
			["", [{ itemId: ITEM, quantity: 3 }]],
			["Frags", [{ itemId: ITEM, quantity: 2 }]],
		]);
		expect(eventCampaignInputSchema.safeParse(body).success).toBe(true);
	});

	test("a campaign players have keeps its contracts out of the request", () => {
		const saved = load({ ...SAVED, started: true });
		expect(saved.fixed).toBe(true);
		const body = campaignInput({ ...saved, finishCount: 1 }, saved, "Event");
		expect(body?.plan).toBeUndefined();
	});

	test("sends for how many players the rewards are", () => {
		const saved = load({ ...SAVED, players: 4 });
		const body = campaignInput({ ...saved, players: 6 }, saved, "Event");
		expect(body?.plan?.players).toBe(6);
		const free = withContracts(null, [newContract(newTask())]);
		expect(campaignInput(free, null, "Event")?.plan?.players).toBe(0);
	});

	test("the items of someone else keep the contracts as they are", () => {
		const saved = load({ ...SAVED, rewardsLocked: true });
		expect([saved.fixed, saved.locked]).toEqual([true, true]);
		const body = campaignInput({ ...saved, players: 9 }, saved, "Event");
		expect(body?.plan).toBeUndefined();
	});

	test("is named after the event without a name of its own", () => {
		const draft = withContracts(null, [newContract(newTask())]);
		expect(campaignInput(draft, null, " My event ")?.name).toBe("My event");
		const long = "x".repeat(200);
		expect(campaignInput(draft, null, long)?.name).toHaveLength(
			EVENT_CAMPAIGN_LIMITS.nameMax
		);
	});

	test("needing as many contracts as there are is needing all", () => {
		const draft = withContracts(null, [
			newContract(newTask()),
			newContract(newTask()),
		]);
		const count = (finishCount: number) =>
			campaignInput({ ...draft, finishCount }, null, "E")?.plan?.finish.count;
		expect(count(1)).toBe(1);
		expect(count(2)).toBe(0);
	});
});

test("all rewards of a campaign share the items the host has", () => {
	const saved = load({
		...SAVED,
		finish: { count: 0, rewards: [{ ...REWARD, quantity: 1 }] },
		held: [{ copies: 12, itemId: ITEM }],
		players: 3,
	});
	const picks = campaignPicks(saved);
	expect(picks.map((p) => p.quantity)).toEqual([4]);
	expect(playersPaid(picks, { items: [], source: "inventory" })).toBe(3);
});

describe("campaignProblem", () => {
	test("an event without contracts needs nothing", () => {
		expect(campaignProblem(null, { hours: 2, serverIp: "" })).toBeNull();
	});

	test("contracts need the server of the event", () => {
		expect(campaignProblem(load(), { hours: 2, serverIp: " " })).toContain(
			"server"
		);
		expect(campaignProblem(load(), LIMITS)).toBeNull();
	});

	test("names the contract whose goal does not fit the event", () => {
		const draft = withContracts(load(), [
			newContract({ ...newTask(), goal: "99999999" }),
		]);
		expect(campaignProblem(draft, LIMITS)).toStartWith("Contract 2: at most");
	});

	test("a contract has a limited number of reward items", () => {
		const many = Array.from({ length: 6 }, (_, i) => picked(String(i)));
		const draft = withContracts(null, [
			newContract(newTask(), { rewards: many }),
		]);
		expect(campaignProblem(draft, LIMITS)).toBe(
			"Contract 1: at most 5 reward items."
		);
	});
});

test("the hours of a campaign are those of the event", () => {
	const startAt = "2026-12-20T18:00";
	const hours = (endAt: string) => campaignHours({ endAt, startAt }, "UTC");
	expect(hours("2026-12-20T21:00")).toBe(3);
	expect(hours("2026-12-20T18:10")).toBe(1);
	// The same start and end is a whole day, up to 23:59.
	expect(Math.floor(hours(startAt))).toBe(23);
});

describe("adding contracts", () => {
	test("a blank one starts on an objective that is open", () => {
		expect(blankContract(OPTIONS.modules)?.task?.code).toBe("kill");
		expect(blankContract([])).toBeNull();
	});

	test("a template brings its tasks as contracts and fills empty fields", () => {
		const [, template] = CONTRACT_TEMPLATES;
		if (!template) {
			throw new Error("fixture");
		}
		const draft = withTemplate(null, template);
		expect(draft.name).toBe(template.name);
		expect(draft.contracts).toHaveLength(template.draft.tasks.length);
		expect(withTemplate(load(), template).name).toBe("The Gathering");
	});

	test("never more than the limit", () => {
		const one = () => newContract(newTask());
		const draft = withContracts(null, Array.from({ length: 30 }, one));
		expect(draft.contracts).toHaveLength(EVENT_CAMPAIGN_LIMITS.contractsMax);
	});

	test("a copy of a past event leaves out what is gone, and rewards", () => {
		const event: PastEventContracts = {
			campaign: {
				...SAVED,
				contracts: [
					{
						id: "a",
						name: "Frags",
						rewards: [REWARD],
						task: { ...KILLS, maps: ["pl_upward", "ctf_gone"] },
					},
					{ id: "b", name: "Hidden", rewards: [], task: null },
				],
			},
			contracts: [],
			id: "e",
			startAt: "2026-01-01T00:00:00.000Z",
			title: "Old event",
		};
		const copy = withPastEvent(null, event, OPTIONS, false);
		expect(copy.contracts).toHaveLength(1);
		expect(copy.contracts[0]?.task?.maps).toEqual(["pl_upward"]);
		expect(copy.contracts[0]?.rewards).toEqual([]);
		const paid = withPastEvent(null, event, OPTIONS, true);
		expect(paid.contracts[0]?.rewards[0]?.quantity).toBe(3);
	});
});

test("a contract without a name shows the words of its task", () => {
	const contract = newContract(newTask());
	expect(contractTitle(contract)).not.toMatch(NUMBERED);
	expect(contractTitle({ ...contract, name: " Mine " })).toBe("Mine");
});

test("contracts move one place at a time", () => {
	const [a, b, c] = [1, 2, 3].map(() => newContract(newTask()));
	if (!(a && b && c)) {
		throw new Error("fixture");
	}
	expect(movedContract([a, b, c], 2, -1)).toEqual([a, c, b]);
	expect(movedContract([a, b, c], 0, 1)).toEqual([b, a, c]);
});
