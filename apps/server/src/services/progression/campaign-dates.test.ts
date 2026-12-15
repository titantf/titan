// The legacy campaign "deathsignal" was imported without startsAt/endsAt
// (1 of 3 campaigns on the prod copy). /admin/progression crashed on it with
// "RangeError: Invalid time value"; the DTOs now send "" for the missing
// dates and the web prints "Unknown".
import { describe, expect, test } from "bun:test";
import { mongoose } from "@hype/db";

import { toCampaignDto } from "./admin";
import { toCampaignSummary } from "./battlepass";

const legacy = {
	_id: new mongoose.Types.ObjectId(),
	enabled: false,
	legacyId: 3,
	name: "Death Signal",
	slug: "deathsignal",
};

describe("campaigns without dates", () => {
	test("the staff DTO sends empty dates instead of throwing", () => {
		const dto = toCampaignDto(legacy);
		expect(dto.startsAt).toBe("");
		expect(dto.endsAt).toBe("");
	});

	test("the public summary lists it as ended with empty dates", () => {
		const summary = toCampaignSummary(legacy, new Date("2026-12-09T00:00:00Z"));
		expect(summary).toMatchObject({ ended: true, endsAt: "", startsAt: "" });
	});

	test("a dated campaign keeps its dates", () => {
		const startsAt = new Date("2018-06-30T00:00:00.000Z");
		const endsAt = new Date("2018-10-30T00:00:00.000Z");
		const summary = toCampaignSummary(
			{ ...legacy, endsAt, startsAt },
			new Date("2018-07-01T00:00:00Z")
		);
		expect(summary).toMatchObject({
			ended: false,
			endsAt: endsAt.toISOString(),
			startsAt: startsAt.toISOString(),
		});
		expect(toCampaignDto({ ...legacy, endsAt, startsAt }).startsAt).toBe(
			startsAt.toISOString()
		);
	});
});
