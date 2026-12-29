// The old campaigns' own pictures (#2397): one that has none gets its own, a
// group loses its picture from another website, and staff's choice stays.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
	ChallengeCategoryModel,
	ChallengeSetModel,
	EventModel,
} from "@hype/db";

import {
	CAMPAIGN_PICTURES,
	EVENT_PICTURES,
	ensureCampaignPictures,
	GROUP_PICTURES,
	pictureAt,
} from "../../challenges/campaign-pictures";
import { setupSuite } from "./challenges-contracts.fixtures";

setupSuite();

const STAFF = "/uploads/staff.webp";
const PUBLIC = join(import.meta.dir, "../../../../../web/public");
const [[emptyId = "", emptyName = ""] = [], [staffId = ""] = []] =
	Object.entries(CAMPAIGN_PICTURES);
const [[oldId = "", old] = [], [ownId = ""] = []] =
	Object.entries(GROUP_PICTURES);

test("an empty picture is filled, an old group picture is replaced, staff's stay", async () => {
	await ChallengeCategoryModel.insertMany([
		{ _id: oldId, banner: `${old?.old}?token=1`, name: "Old" },
		{ _id: ownId, banner: STAFF, name: "Staff" },
	]);
	await ChallengeSetModel.insertMany([
		{ _id: emptyId, categoryId: oldId, name: "Empty" },
		{ _id: staffId, categoryId: ownId, image: STAFF, name: "Chosen" },
	]);

	expect(await ensureCampaignPictures()).toEqual({
		campaigns: [emptyName],
		events: [],
		groups: [old?.picture ?? ""],
	});
	const image = async (id: string) =>
		(await ChallengeSetModel.findById(id).lean())?.image;
	const banner = async (id: string) =>
		(await ChallengeCategoryModel.findById(id).lean())?.banner;
	expect(await image(emptyId)).toBe(pictureAt(emptyName));
	expect(await image(staffId)).toBe(STAFF);
	expect(await banner(oldId)).toBe(old?.picture);
	expect(await banner(ownId)).toBe(STAFF);

	// All in place: nothing left to do.
	expect(await ensureCampaignPictures()).toEqual({
		campaigns: [],
		events: [],
		groups: [],
	});
});

test("an old event whose picture is gone gets one of ours, staff's stays", async () => {
	const [[goneId = "", gone] = [], [chosenId = ""] = []] =
		Object.entries(EVENT_PICTURES);
	const startAt = new Date("2021-02-21T16:10:00.000Z");
	await EventModel.insertMany([
		{ _id: goneId, banner: `${gone?.old}a.jpg`, startAt, title: "Gone" },
		{ _id: chosenId, banner: STAFF, startAt, title: "Chosen" },
	]);
	expect((await ensureCampaignPictures()).events).toEqual([
		gone?.picture ?? "",
	]);
	const banner = async (id: string) =>
		(await EventModel.findById(id).lean())?.banner;
	expect(await banner(goneId)).toBe(gone?.picture);
	expect(await banner(chosenId)).toBe(STAFF);
	expect((await ensureCampaignPictures()).events).toEqual([]);
});

test("each campaign has its own picture, with its credit", () => {
	const credits = readFileSync(
		join(PUBLIC, "art/challenges/CREDITS.md"),
		"utf8"
	);
	const names = Object.values(CAMPAIGN_PICTURES);
	expect(new Set(names).size).toBe(names.length);
	for (const name of names) {
		expect([name, existsSync(join(PUBLIC, pictureAt(name)))]).toEqual([
			name,
			true,
		]);
		expect(credits).toContain(`\`${name}.webp\``);
	}
	for (const { picture } of [
		...Object.values(GROUP_PICTURES),
		...Object.values(EVENT_PICTURES),
	]) {
		expect([picture, existsSync(join(PUBLIC, picture))]).toEqual([
			picture,
			true,
		]);
	}
});
