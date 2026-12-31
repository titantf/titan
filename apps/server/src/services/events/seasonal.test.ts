// Seasonal events (#144): the public list (published only, with a status),
// the staff changes with their log lines, and the one-time seed.
//
// Run: bun test src/services/events/seasonal.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	lunarNewYearEnd,
	lunarNewYearStart,
} from "@hype/contracts/lunar-new-year";
import {
	type SeasonalEventValues,
	seasonalEventInputSchema,
} from "@hype/contracts/seasonal-events";
import {
	ChallengeSetModel,
	mongoose,
	SeasonalEventModel,
	ServerLogModel,
} from "@hype/db";

import { NEW_YEAR_2027 } from "../challenges/new-year-pack";
import { PET_WEEK } from "../challenges/pet-week-pack";
import { SMISSMAS_2026 } from "../challenges/season-pack";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import {
	createSeasonalEvent,
	deleteSeasonalEvent,
	listSeasonalEvents,
	listStaffSeasonalEvents,
	updateSeasonalEvent,
} from "./seasonal";
import {
	addNewYearEventOnce,
	addPetWeekEventOnce,
	CLOSED_SMISSMAS_REWARDS,
	dateSmissmasSnowOnce,
	drawNewYearOnce,
	dropClosedSmissmasRewardsOnce,
	FIRST_NEW_YEAR_PICTURE,
	linkSmissmasCampaignOnce,
	NEW_YEAR_EVENT,
	NEW_YEAR_MIGRATION_ID,
	NEW_YEAR_PICTURE_MIGRATION_ID,
	openSmissmasCampaignOnce,
	PET_WEEK_EVENT,
	PET_WEEK_MIGRATION_ID,
	SEASONAL_SEED,
	SEASONAL_SEED_MIGRATION_ID,
	SMISSMAS_CAMPAIGN_MIGRATION_ID,
	SMISSMAS_OPEN_MIGRATION_ID,
	SMISSMAS_SNOW_MIGRATION_ID,
	seedSeasonalEventsOnce,
} from "./seasonal-seed";

setDefaultTimeout(30_000);

const actor = { id: new mongoose.Types.ObjectId(), name: "Staff" };
const NOW = new Date("2026-12-22T08:00:00Z");

const smissmas: SeasonalEventValues = {
	banner: "",
	endsAt: new Date("2027-01-10T00:00:00Z"),
	kind: "smissmas",
	links: [{ href: "/advent", label: "Advent calendar" }],
	published: true,
	rewards: ["A gift"],
	startsAt: new Date("2026-12-01T00:00:00Z"),
	summary: "Snow on every server.",
	title: "Smissmas",
};

const forgetSeed = () =>
	mongoose.connection
		.collection<{ _id: string }>("data_migrations")
		.deleteMany({
			_id: {
				$in: [
					NEW_YEAR_MIGRATION_ID,
					NEW_YEAR_PICTURE_MIGRATION_ID,
					PET_WEEK_MIGRATION_ID,
					SEASONAL_SEED_MIGRATION_ID,
					SMISSMAS_CAMPAIGN_MIGRATION_ID,
					SMISSMAS_OPEN_MIGRATION_ID,
					SMISSMAS_SNOW_MIGRATION_ID,
				],
			},
		});

beforeAll(async () => {
	await setupGameTests(["SeasonalEvent", "ServerLog"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await SeasonalEventModel.deleteMany({});
	await ServerLogModel.deleteMany({});
	await forgetSeed();
});

describe("seasonal events", () => {
	test("visitors see published events with their status, staff see drafts too", async () => {
		const live = await createSeasonalEvent(actor, smissmas);
		await createSeasonalEvent(actor, {
			...smissmas,
			published: false,
			title: "Draft",
		});
		const items = await listSeasonalEvents(NOW);
		expect(items).toEqual([
			{
				banner: "",
				endsAt: "2027-01-10T00:00:00.000Z",
				id: live.id,
				kind: "smissmas",
				links: [{ href: "/advent", label: "Advent calendar" }],
				rewards: ["A gift"],
				startsAt: "2026-12-01T00:00:00.000Z",
				status: "current",
				summary: "Snow on every server.",
				title: "Smissmas",
			},
		]);
		expect(await listStaffSeasonalEvents(NOW)).toHaveLength(2);
	});

	test("a change and a delete are saved and logged", async () => {
		const { id } = await createSeasonalEvent(actor, smissmas);
		const changed = await updateSeasonalEvent(actor, id, {
			...smissmas,
			links: [],
			title: "Smissmas 2026",
		});
		expect(changed.title).toBe("Smissmas 2026");
		expect(changed.links).toEqual([]);
		await deleteSeasonalEvent(actor, id);
		expect(await listStaffSeasonalEvents(NOW)).toEqual([]);
		expect(await ServerLogModel.countDocuments({})).toBe(3);
	});

	test("a form opened before someone else's change does not undo it", async () => {
		const { id, version } = await createSeasonalEvent(actor, smissmas);
		const seen = new Date(String(version));
		const first = await updateSeasonalEvent(actor, id, {
			...smissmas,
			title: "First",
			version: seen,
		});
		expect(first.version).not.toBe(version);
		await expect(
			updateSeasonalEvent(actor, id, {
				...smissmas,
				title: "Second",
				version: seen,
			})
		).rejects.toMatchObject({ status: 409 });
		const [kept] = await listStaffSeasonalEvents(NOW);
		expect(kept).toMatchObject({ title: "First", version: first.version });
		// A caller that names no version saves as before.
		await updateSeasonalEvent(actor, id, { ...smissmas, title: "Third" });
		expect((await listStaffSeasonalEvents(NOW))[0]?.title).toBe("Third");
	});

	test("an unknown event is a 404", async () => {
		const id = String(new mongoose.Types.ObjectId());
		await expect(updateSeasonalEvent(actor, id, smissmas)).rejects.toThrow(
			"Seasonal event not found"
		);
		await expect(deleteSeasonalEvent(actor, id)).rejects.toThrow(
			"Seasonal event not found"
		);
	});
});

describe("the seed", () => {
	test("every entry is one staff could have saved", () => {
		for (const event of [...SEASONAL_SEED, NEW_YEAR_EVENT, PET_WEEK_EVENT]) {
			const result = seasonalEventInputSchema.safeParse({
				...event,
				endsAt: event.endsAt.toISOString(),
				startsAt: event.startsAt.toISOString(),
			});
			expect(result.success).toBe(true);
		}
	});

	test("Lunar New Year has the dates of the red packets", () => {
		const event = SEASONAL_SEED.find((e) => e.kind === "lunar-new-year");
		expect(event?.startsAt.getTime()).toBe(lunarNewYearStart(2027) ?? 0);
		expect(event?.endsAt.getTime()).toBe(lunarNewYearEnd(2027) ?? 0);
	});

	test.each([
		[NEW_YEAR_EVENT, NEW_YEAR_2027],
		[PET_WEEK_EVENT, PET_WEEK],
	])("has the dates, name and picture of its campaign: %#", (event, pack) => {
		expect(event.startsAt).toEqual(pack.unlockAt);
		expect(event.endsAt.getTime()).toBe(pack.expiresAt?.getTime() ?? 0);
		expect(event.title).toBe(pack.name);
		expect(event.banner).toBe(pack.image ?? "");
	});

	test("runs once: what staff delete stays deleted", async () => {
		expect(await seedSeasonalEventsOnce()).toEqual({
			changed: SEASONAL_SEED.length,
		});
		await SeasonalEventModel.deleteOne({ title: "Season of Horror" });
		expect(await seedSeasonalEventsOnce()).toBeNull();
		expect(await SeasonalEventModel.countDocuments({})).toBe(
			SEASONAL_SEED.length - 1
		);
	});

	test("Smissmas gets the link to its campaign once (#1892)", async () => {
		await seedSeasonalEventsOnce();
		const saved = { kind: "smissmas" } as const;
		const links = async () =>
			(await SeasonalEventModel.findOne(saved).lean())?.links.map(
				({ href }) => href
			);
		const old = [{ href: "/advent", label: "Advent calendar" }];
		await SeasonalEventModel.updateOne(saved, { $set: { links: old } });
		expect(await linkSmissmasCampaignOnce()).toEqual({ changed: 1 });
		expect(await links()).toEqual(["/advent", "/contracts/campaign"]);
		await SeasonalEventModel.updateOne(saved, { $set: { links: old } });
		expect(await linkSmissmasCampaignOnce()).toBeNull();
		expect(await links()).toEqual(["/advent"]);
	});

	test("the Smissmas link opens its own campaign, once", async () => {
		await seedSeasonalEventsOnce();
		const saved = { kind: "smissmas" } as const;
		const hrefs = async () =>
			(await SeasonalEventModel.findOne(saved).lean())?.links.map(
				({ href }) => href
			);
		// No campaign yet: the step waits for it.
		expect(await openSmissmasCampaignOnce()).toBeNull();
		const { _id } = await ChallengeSetModel.create({
			categoryId: new mongoose.Types.ObjectId(),
			name: SMISSMAS_2026.name,
			seasonKey: SMISSMAS_2026.key,
		});
		expect(await openSmissmasCampaignOnce()).toEqual({ changed: 1 });
		expect(await hrefs()).toEqual([
			"/advent",
			"/secret-santa",
			`/contracts/campaign?set=${String(_id)}`,
		]);
		const links = [{ href: "/contracts/campaign", label: "All campaigns" }];
		await SeasonalEventModel.updateOne(saved, { $set: { links } });
		expect(await openSmissmasCampaignOnce()).toBeNull();
		expect(await hrefs()).toEqual(["/contracts/campaign"]);
	});

	test("a Smissmas link that staff changed stays", async () => {
		await seedSeasonalEventsOnce();
		const saved = { kind: "smissmas" } as const;
		const links = [{ href: "/contracts", label: "Smissmas contracts" }];
		await SeasonalEventModel.updateOne(saved, { $set: { links } });
		await ChallengeSetModel.create({
			categoryId: new mongoose.Types.ObjectId(),
			name: SMISSMAS_2026.name,
			seasonKey: SMISSMAS_2026.key,
		});
		expect(await openSmissmasCampaignOnce()).toEqual({ changed: 0 });
		const event = await SeasonalEventModel.findOne(saved).lean();
		expect(event?.links.map(({ href }) => href)).toEqual(["/contracts"]);
	});

	test("New Year is on now while its campaign runs, added once", async () => {
		expect(await addNewYearEventOnce()).toEqual({ changed: 1 });
		const [event] = await listSeasonalEvents(new Date("2027-01-01T00:00:00Z"));
		expect(event).toMatchObject({
			endsAt: "2027-01-02T16:00:00.000Z",
			startsAt: "2026-12-30T16:00:00.000Z",
			status: "current",
			title: "New Year 2027",
		});
		await SeasonalEventModel.deleteMany({});
		expect(await addNewYearEventOnce()).toBeNull();
		expect(await SeasonalEventModel.countDocuments({})).toBe(0);
	});

	test("New Year gets its own picture once, on the event and the campaign", async () => {
		await addNewYearEventOnce();
		const saved = { title: NEW_YEAR_EVENT.title };
		await SeasonalEventModel.updateOne(saved, {
			$set: { banner: FIRST_NEW_YEAR_PICTURE },
		});
		const key = { seasonKey: NEW_YEAR_2027.key };
		await ChallengeSetModel.create({
			...key,
			categoryId: new mongoose.Types.ObjectId(),
			image: FIRST_NEW_YEAR_PICTURE,
			name: NEW_YEAR_2027.name,
		});
		expect(await drawNewYearOnce()).toEqual({ changed: 2 });
		const event = await SeasonalEventModel.findOne(saved).lean();
		expect(event?.banner).toBe(NEW_YEAR_EVENT.banner);
		const campaign = await ChallengeSetModel.findOne(key).lean();
		expect(campaign?.image).toBe(NEW_YEAR_2027.image);
		expect(await drawNewYearOnce()).toBeNull();
	});

	test("a New Year picture that staff chose stays", async () => {
		await addNewYearEventOnce();
		const saved = { title: NEW_YEAR_EVENT.title };
		const banner = "/landing/celebrations.webp";
		await SeasonalEventModel.updateOne(saved, { $set: { banner } });
		expect(await drawNewYearOnce()).toEqual({ changed: 0 });
		const event = await SeasonalEventModel.findOne(saved).lean();
		expect(event?.banner).toBe(banner);
	});

	test("Pet Week comes after New Year, is over after a week, and is added once", async () => {
		expect(await addPetWeekEventOnce()).toEqual({ changed: 1 });
		const statusAt = async (time: string) =>
			(await listSeasonalEvents(new Date(time)))[0]?.status;
		expect(await statusAt("2027-01-02T15:59:59Z")).toBe("upcoming");
		expect(await statusAt("2027-01-02T16:00:00Z")).toBe("current");
		expect(await statusAt("2027-01-09T16:00:01Z")).toBe("past");
		await SeasonalEventModel.deleteMany({});
		expect(await addPetWeekEventOnce()).toBeNull();
		expect(await SeasonalEventModel.countDocuments({})).toBe(0);
	});

	test("Smissmas says when its snow stops and keeps staff's words", async () => {
		await seedSeasonalEventsOnce();
		const saved = { kind: "smissmas" } as const;
		await SeasonalEventModel.updateOne(saved, {
			$set: { summary: "Snow on the site, a calendar and five challenges." },
		});
		expect(await dateSmissmasSnowOnce()).toEqual({ changed: 1 });
		const event = await SeasonalEventModel.findOne(saved).lean();
		expect(event?.summary).toBe(
			"Snow on the site until 15 January, a calendar and five challenges."
		);
		expect(await dateSmissmasSnowOnce()).toBeNull();
	});

	test("Smissmas stops offering what closed at Christmas and keeps staff's words", async () => {
		await seedSeasonalEventsOnce();
		const saved = { kind: "smissmas" } as const;
		const kept = "1 year of Titan+ for all five Smissmas challenges.";
		await SeasonalEventModel.updateOne(saved, {
			$set: { rewards: [kept, ...CLOSED_SMISSMAS_REWARDS] },
		});
		expect(await dropClosedSmissmasRewardsOnce()).toEqual({ changed: 1 });
		const event = await SeasonalEventModel.findOne(saved).lean();
		expect(event?.rewards).toEqual([kept]);
		expect(await dropClosedSmissmasRewardsOnce()).toBeNull();
	});
});
