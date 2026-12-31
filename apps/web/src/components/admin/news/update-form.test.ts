/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { StaffUpdateRow } from "@hype/contracts/staff-updates";

import {
	blankUpdate,
	moveDate,
	shownOn,
	UPDATE_FIELD,
	type UpdateFormValues,
	updateFormErrors,
	updateFromRow,
	updateInput,
} from "./update-form";

// 1 Dec 2026 07:59 in Singapore is still 30 Nov, 23:59 in UTC.
const NOW = new Date("2026-12-01T07:59:30+08:00");
const SINGAPORE = "Asia/Singapore";

const row = (over: Partial<StaffUpdateRow> = {}): StaffUpdateRow => ({
	body: "All **weekend**.",
	cover: "",
	createdBy: null,
	date: "2026-11-13T18:30:15.000Z",
	discord: false,
	discordAt: null,
	email: false,
	emailAt: null,
	gameUntil: null,
	href: "/updates/double-xp",
	id: "a".repeat(24),
	launcher: true,
	link: "https://titan.tf/blog/1",
	site: true,
	source: "titan",
	state: "live",
	summary: "Double XP on every server",
	title: "Double XP",
	type: "promo",
	version: null,
	...over,
});

const filled = (over: Partial<UpdateFormValues> = {}): UpdateFormValues => ({
	...blankUpdate(NOW, "UTC"),
	summary: " Double XP on every server ",
	title: " Double XP ",
	...over,
});

const errorsOf = (values: UpdateFormValues) =>
	Object.fromEntries(
		Object.entries(updateFormErrors(values, NOW)).filter(
			([, message]) => message
		)
	);

describe("update form", () => {
	test("a new one goes out now: site, launcher and a week in game", () => {
		expect(blankUpdate(NOW, SINGAPORE)).toMatchObject({
			dated: false,
			discord: false,
			email: false,
			game: true,
			gameUntil: "2026-12-08T07:59",
			launcher: true,
			site: true,
			type: "new",
		});
		expect(updateInput(filled())).toEqual({
			body: "",
			cover: "",
			date: null,
			discord: false,
			email: false,
			gameUntil: "2026-12-07T23:59:00.000Z",
			hidden: false,
			launcher: true,
			link: "",
			site: true,
			summary: "Double XP on every server",
			title: "Double XP",
			type: "new",
		});
	});

	test("editing keeps the stored times, down to the second", () => {
		const stored = row({
			date: "2026-12-05T10:00:15.000Z",
			gameUntil: "2026-12-12T10:00:45.000Z",
			state: "scheduled",
		});
		const values = updateFromRow(stored, NOW, SINGAPORE);
		expect(values).toMatchObject({
			date: "2026-12-05T18:00",
			dated: true,
			game: true,
			gameUntil: "2026-12-12T18:00",
		});
		expect(updateInput(values, stored)).toMatchObject({
			date: stored.date,
			gameUntil: stored.gameUntil,
		});
	});

	test("one that is out keeps its date; out of the game stays out", () => {
		const stored = row({ version: "2026-11-14T09:00:00.000Z" });
		expect(updateInput(updateFromRow(stored, NOW, "UTC"), stored)).toEqual({
			body: stored.body,
			cover: "",
			date: null,
			discord: false,
			email: false,
			gameUntil: null,
			hidden: false,
			launcher: true,
			link: stored.link,
			site: true,
			summary: stored.summary,
			title: stored.title,
			version: stored.version,
		});
	});

	test("shown again: an old post keeps its date, a draft goes out now", () => {
		const old = row({ source: "hype-patches", state: "hidden", type: "patch" });
		expect(updateFromRow(old, NOW, "UTC")).toMatchObject({
			dated: true,
			hidden: true,
		});
		const draft = row({ state: "hidden" });
		expect(updateFromRow(draft, NOW, "UTC").dated).toBe(false);
		const later = row({ date: "2027-01-01T00:00:00.000Z", state: "hidden" });
		expect(updateFromRow(later, NOW, "UTC").dated).toBe(true);
	});

	test("the kind of an old post stays until staff choose a label", () => {
		const old = row({ source: "hype-patches", type: "patch" });
		const values = updateFromRow(old, NOW, "UTC");
		expect(values.type).toBe("update");
		expect(updateInput(values, old)).not.toHaveProperty("type");
		expect(updateInput({ ...values, type: "fix" }, old)?.type).toBe("fix");
	});

	test("the end in game follows the date until staff set it", () => {
		const values = filled({ dated: true });
		expect(moveDate(values, "2026-12-10T12:00", true)).toMatchObject({
			date: "2026-12-10T12:00",
			gameUntil: "2026-12-17T12:00",
		});
		expect(moveDate(values, "2026-12-10T12:00", false).gameUntil).toBe(
			values.gameUntil
		);
		expect(moveDate(values, "", true).gameUntil).toBe(values.gameUntil);
	});

	test("errors sit on their fields", () => {
		expect(errorsOf(filled())).toEqual({});
		expect(errorsOf(filled({ summary: " ", title: "" }))).toEqual({
			[UPDATE_FIELD.summary]:
				"Say it in one short line. The game shows this line.",
			[UPDATE_FIELD.title]: "Give it a title.",
		});
		for (const link of ["titan.tf/blog", "javascript:1"]) {
			expect(errorsOf(filled({ link }))).toEqual({
				[UPDATE_FIELD.link]: "Use a full https:// link, or leave it empty.",
			});
		}
		expect(errorsOf(filled({ cover: "//evil.test/a.png" }))).toEqual({
			[UPDATE_FIELD.cover]: "Use a full https:// address, or leave it empty.",
		});
		expect(errorsOf(filled({ cover: "/images/a.png" }))).toEqual({});
		expect(errorsOf(filled({ date: "", dated: true }))).toEqual({
			[UPDATE_FIELD.date]: "Enter the date and time it goes out.",
		});
		expect(errorsOf(filled({ gameUntil: "" }))).toEqual({
			[UPDATE_FIELD.gameUntil]: "Enter the date and time it leaves the game.",
		});
		const late = "It must leave the game later than it goes out.";
		expect(errorsOf(filled({ gameUntil: "2026-11-30T12:00" }))).toEqual({
			[UPDATE_FIELD.gameUntil]: late,
		});
		expect(errorsOf(filled({ date: "2027-01-01T00:00", dated: true }))).toEqual(
			{ [UPDATE_FIELD.gameUntil]: late }
		);
		// Out of the game: its end is not read.
		expect(errorsOf(filled({ game: false, gameUntil: "" }))).toEqual({});
	});

	test("it shows somewhere, or it is hidden", () => {
		const nowhere = { game: false, launcher: false, site: false };
		expect(errorsOf(filled(nowhere))).toEqual({
			[UPDATE_FIELD.site]: "Switch on at least one place.",
		});
		expect(errorsOf(filled({ ...nowhere, hidden: true }))).toEqual({});
	});

	test("the list names the places", () => {
		expect(shownOn(row())).toEqual(["Site", "Launcher"]);
		expect(
			shownOn(row({ discord: true, gameUntil: "2026-12-12T10:00:00.000Z" }))
		).toEqual(["Site", "Game", "Launcher", "Discord"]);
		expect(shownOn(row({ email: true, launcher: false }))).toEqual([
			"Site",
			"Email",
		]);
		expect(shownOn(row({ state: "hidden" }))).toEqual([]);
	});
});
