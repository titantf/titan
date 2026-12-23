/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { HubCategory, HubChallenge, HubSet } from "../types";
import {
	campaignOf,
	isWaiting,
	pickCampaign,
	segmentsOf,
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

const statesOf = (s: HubSet) =>
	campaignOf(category([s]), s, "live").steps.map((step) => step.state);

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
		const groups = [{ category: all, sets: all.sets }];
		expect(pickCampaign(groups, null, "live")?.set.id).toBe("open");
		expect(pickCampaign(groups, "gathering", "live")?.set.id).toBe("gathering");
	});
});

test("a campaign that waits for another one names it", () => {
	const later = set("later", { buckets: ["available"], lockedBy: ["Act I"] });
	expect(isWaiting(later)).toBe(true);
	expect(waitWords(later)).toBe("Opens when you finish Act I");
});
