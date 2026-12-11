// HTTP tests of the eight text kinds of the Item Designer (Prefix Divider,
// Hud Title, Join / Leave / Join Team Message, Death Card, Spectator Tag,
// *DEAD* Tag): the game's #RRGGBB|text function each one stores, its 16
// colours, its rules per type (lengths, divider symbols, word filter, {name}
// and {team}), and that they cannot be saved without their design. Also: the
// default item types list.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { DESIGNER_KINDS } from "@hype/contracts/workshop-designer";

import { clearTestDatabase } from "../../testing/db";
import type { TestUser } from "../../testing/workshop-designer";
import {
	call,
	db,
	designed,
	detailOf,
	formEdit,
	makeUser,
	submitDesign,
} from "../../testing/workshop-designer";

const { mongoose } = db;

/** BEL: a colour byte in TF2 chat. */
const CONTROL_CHARACTER = String.fromCharCode(7);

let author: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	author = await makeUser();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const submit = (body: Record<string, unknown>) => submitDesign(author, body);

describe("workshop item types", () => {
	test("every designer kind is in the default list", async () => {
		const filters = await call<{ item: { name: string }[] }>(
			"GET",
			"/filters",
			null
		);
		const names = filters.body.item.map((row) => row.name);
		for (const kind of DESIGNER_KINDS) {
			expect(names).toContain(kind.itemType);
		}
	});
});

describe("text kinds", () => {
	const text = (kind: string, tagText: string, color = "ffd700") =>
		submit(designed({ color, kind, tagText }));

	test("each kind stores the game's #RRGGBB|<text> as its function", async () => {
		const cases: [string, string, string][] = [
			["prefix-divider", "»", "Prefix Divider"],
			["prefix-divider", "|", "Prefix Divider"],
			["hud-title", "Demoknight Main", "Hud Title"],
			// Not "kicked": the game blocks words of its own server notices.
			["join-message", "{name} burst through the door", "Join Message"],
			["leave-message", "{name} rage quit", "Leave Message"],
			[
				"join-team-message",
				"{name} now fights for {team}",
				"Join Team Message",
			],
			["death-card", "I'll be back.", "Death Card"],
			["spectator-tag", "GHOST", "Spectator Tag"],
			["dead-tag", "RIP", "Dead Tag"],
		];
		for (const [kind, line, itemType] of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one author, sequential submissions
			const created = await text(kind, `  ${line}  `);
			expect([kind, created.status]).toEqual([kind, 201]);
			const detail = await detailOf(created.body.id);
			expect(detail.submission).toMatchObject({
				itemFunction: `#FFD700|${line}`,
				itemName: "Test item",
				itemType,
			});
			expect(detail.design).toMatchObject({
				color: "ffd700",
				kind,
				tagText: line,
			});
		}
	});

	test("only the game's 16 colours", async () => {
		expect((await text("hud-title", "Hi", "FF4040")).status).toBe(201);
		const off = await text("hud-title", "Hi", "ffcc00");
		expect([off.status, off.code]).toEqual([
			422,
			"DESIGN_COLOR_NOT_IN_PALETTE",
		]);
		const noColour = await submit(
			designed({ kind: "hud-title", tagText: "Hi" })
		);
		expect(noColour.code).toBe("DESIGN_COLOR_REQUIRED");
	});

	test("length limits per kind", async () => {
		const limits: [string, number, string][] = [
			["prefix-divider", 3, "~"],
			["hud-title", 24, "x"],
			["death-card", 80, "x"],
			["spectator-tag", 10, "x"],
			["dead-tag", 10, "x"],
		];
		for (const [kind, max, ch] of limits) {
			// biome-ignore lint/performance/noAwaitInLoops: one author, sequential submissions
			expect((await text(kind, ch.repeat(max))).status).toBe(201);
			expect((await text(kind, ch.repeat(max + 1))).code).toBe("TEXT_TOO_LONG");
		}
		const filler = "x".repeat(64 - "{name}".length);
		expect((await text("join-message", `{name}${filler}`)).status).toBe(201);
		expect((await text("join-message", `{name}${filler}x`)).code).toBe(
			"TEXT_TOO_LONG"
		);
	});

	test("plain text and the game's divider symbols", async () => {
		expect((await text("hud-title", "")).code).toBe("TEXT_EMPTY");
		expect((await text("hud-title", "two\nlines")).code).toBe("TEXT_CONTROL");
		expect((await text("hud-title", `bell${CONTROL_CHARACTER}`)).code).toBe(
			"TEXT_CONTROL"
		);
		expect((await text("hud-title", "<b>Red</b>")).code).toBe("TEXT_MARKUP");
		expect((await text("prefix-divider", "ab")).code).toBe("TEXT_SYMBOLS");
		expect((await text("prefix-divider", "◆")).code).toBe("TEXT_SYMBOLS");
	});

	test("{name} in every message, {team} only in a Join Team Message", async () => {
		for (const kind of ["join-message", "join-team-message", "leave-message"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one author, sequential submissions
			const res = await text(kind, "someone arrived");
			expect([kind, res.code]).toEqual([kind, "TEXT_MISSING_NAME"]);
		}
		const team = await text("join-message", "{name} joined {team}");
		const { error } = team.body as unknown as { error?: { message?: string } };
		expect([team.code, error?.message]).toEqual([
			"TEXT_MARKUP",
			"{team} works only in a Join Team Message.",
		]);
		expect((await text("join-team-message", "{name} is here")).status).toBe(
			201
		);
	});

	test("the game's word filter", async () => {
		for (const line of ["ADMIN", "M0D", "s t a f f", "titan.tf", "Ѕystem"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one author, sequential submissions
			expect([line, (await text("hud-title", line)).code]).toEqual([
				line,
				"TEXT_BLOCKED",
			]);
		}
		expect((await text("join-message", "{name} the Admin joined")).code).toBe(
			"TEXT_BLOCKED"
		);
		expect((await text("hud-title", "Modest Demoman")).status).toBe(201);
	});

	test("the normal form cannot save a text kind without its design", async () => {
		const res = await submit({
			itemName: "A title",
			itemType: "Hud Title",
			title: "Typed in the normal form",
			type: "Item",
		});
		expect([res.status, res.code]).toEqual([422, "DESIGN_REQUIRED"]);
		const plain = await submit({
			itemName: "A trail",
			itemType: "Others",
			title: "Still fine",
			type: "Item",
		});
		expect(plain.status).toBe(201);
		const changed = await call(
			"PATCH",
			`/submissions/${plain.body.id}`,
			author,
			formEdit({ itemType: "Hud Title" })
		);
		expect(changed.code).toBe("DESIGN_REQUIRED");
	});
});
