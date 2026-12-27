// The limited campaign of the live feed (#1684): when it shows.
import { expect, test } from "bun:test";

import { PET_WEEK } from "../challenges/pet-week-pack";
import { NEW_YEAR_2027, SMISSMAS_2026 } from "../challenges/season-pack";
import { SEASON_KEYS } from "../challenges/season-preview";
import { campaignPart } from "./campaign-part";

const NOW = new Date("2026-12-27T12:00:00.000Z");
const newYear = {
	expiresAt: new Date("2027-01-02T16:00:00.000Z"),
	image: "/landing/scenes/winter-trio.webp",
	name: "New Year 2027",
	unlockAt: new Date("2026-12-30T16:00:00.000Z"),
};
const smissmas = {
	expiresAt: new Date("2027-01-07T00:00:00.000Z"),
	image: "",
	name: "Smissmas",
	unlockAt: new Date("2026-12-15T00:00:00.000Z"),
};

test("a short campaign to come goes before the long one around it", () => {
	expect(campaignPart([smissmas, newYear], NOW)).toEqual({
		endsAt: "2027-01-02T16:00:00.000Z",
		image: "/landing/scenes/winter-trio.webp",
		name: "New Year 2027",
		startsAt: "2026-12-30T16:00:00.000Z",
	});
});

test("New Year, then Pet Week, then the rest of Smissmas", () => {
	const packs = [SMISSMAS_2026, PET_WEEK, NEW_YEAR_2027];
	expect(packs.every(({ key }) => SEASON_KEYS.includes(key))).toBe(true);
	const nameAt = (iso: string) => campaignPart(packs, new Date(iso))?.name;
	// Pet Week opens within the week from 26 December on: it waits its turn.
	expect(nameAt("2026-12-27T12:00:00Z")).toBe("New Year 2027");
	expect(nameAt("2027-01-01T12:00:00Z")).toBe("New Year 2027");
	expect(nameAt("2027-01-02T15:59:59Z")).toBe("New Year 2027");
	expect(nameAt("2027-01-02T16:00:00Z")).toBe("Pet Week");
	expect(nameAt("2027-01-09T15:59:59Z")).toBe("Pet Week");
	expect(nameAt("2027-01-09T16:00:00Z")).toBe("Smissmas 2026");
});

test("more than a week ahead, or over: not shown", () => {
	const early = new Date("2026-12-23T15:59:00.000Z");
	expect(campaignPart([newYear], early)).toBeNull();
	expect(campaignPart([smissmas, newYear], early)?.name).toBe("Smissmas");
	expect(campaignPart([newYear], newYear.expiresAt)).toBeNull();
});

test("no picture is null, a pack without an end or a start is none", () => {
	expect(campaignPart([smissmas], NOW)?.image).toBeNull();
	expect(campaignPart([{ ...newYear, expiresAt: null }], NOW)).toBeNull();
	expect(campaignPart([{ ...newYear, unlockAt: null }], NOW)).toBeNull();
	expect(campaignPart([], NOW)).toBeNull();
});
