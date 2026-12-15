// Type and Major rules, on real titles of the titantf Steam group and of hype
// records. Each rule has titles that must match it and titles that a looser
// rule would catch by mistake.
//   cd apps/server && bun test src/services/updates/classify.test.ts
import { describe, expect, test } from "bun:test";
import type { UpdateType } from "@hype/contracts/updates-limits";

import { hypeMajor, steamMajor, steamType } from "./classify";

describe("steamType", () => {
	const cases: [string, UpdateType][] = [
		["Patch 2.4.1", "patch"],
		["Hotfix for the crash on spawn", "patch"],
		["[Freak Fortress] The long awaited pyro nerf", "patch"],
		["Content Update 3", "patch"],
		["Servers updated to the new TF2 version", "patch"],
		["All Games for $1 - Limited Time", "promo"],
		["Lifetime Donor is back for the weekend", "promo"],
		["Season of Horror", "event"],
		["Santa's Workshop: Christmas Event Day 1", "event"],
		["Double XP weekend", "event"],
		["2017 Year in Review", "blog"],
		["Titan.tf Roadmap", "blog"],
		["PSA: Beware of scam bots", "announcement"],
		["Scheduled maintenance tonight", "announcement"],
		["Introducing the Web Store", "update"],
		["New Servers", "update"],
		["ATTACK ON TEUFORT BETA - OFFICIAL ANNOUNCEMENT", "update"],
		["Join Our Discord! (for a good reason)", "update"],
		["Thank you all", "announcement"],
	];
	for (const [title, type] of cases) {
		test(`${title} is ${type}`, () => {
			expect(steamType(title)).toBe(type);
		});
	}
});

describe("steamMajor", () => {
	test("the posts that opened a season, an event or a new version", () => {
		for (const title of [
			"Titan.tf Reboot Update",
			"Welcome to Titan 2",
			"Content Update 3",
			"Season of Horror",
			"Introducing the Web Store",
			"ATTACK ON TEUFORT BETA – OFFICIAL ANNOUNCEMENT",
			"[TRAILER] Titan 2",
			"Machine Attacks Remastered",
		]) {
			expect(steamMajor(title)).toBe(true);
		}
	});

	test("follow-ups and small posts are not Major", () => {
		for (const title of [
			"Content Update 3 hotfix",
			"Santa's Workshop: Christmas Event Day 2",
			"Season of Horror ends tomorrow",
			"Machine Attacks Remastered: patch notes",
			"New Servers",
		]) {
			expect(steamMajor(title)).toBe(false);
		}
	});
});

describe("hypeMajor", () => {
	test("holidays and seasons", () => {
		expect(hypeMajor("Smissmas 2026")).toBe(true);
		expect(hypeMajor("Return of the Legends")).toBe(true);
		expect(hypeMajor("Advent Calendar 2026")).toBe(true);
		expect(hypeMajor("Patch 4.2: Harvest Moon")).toBe(false);
	});
});
