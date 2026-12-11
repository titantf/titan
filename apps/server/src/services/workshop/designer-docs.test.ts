// The Item Designer's player docs quote the code's numbers (limits per kind,
// the blocklist, upload limits): this pins them together, like
// src/docs-parity.test.ts does for the other pages. Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DIVIDER_SYMBOLS } from "@hype/contracts/item-effects";
import {
	BLOCKED_WORDS,
	ITEM_TEXT_PALETTE,
} from "@hype/contracts/item-text-rules";
import {
	AUDIO_UPLOAD_BODY_LIMIT,
	AUDIO_UPLOAD_PATH,
	AUDIO_UPLOADS_PER_HOUR,
	DESIGNER_KINDS,
	isSoundKind,
	isTextKind,
	SOUND_SHORT_MAX_SECONDS,
	SOURCE_FILE_MAX_BYTES,
	UNATTACHED_UPLOAD_TTL_HOURS,
} from "@hype/contracts/workshop-designer";
import { TAG_COLOR_BYTES, TAG_MAX_BYTES } from "@hype/contracts/workshop-tags";

import { SUBMISSION_GEMS_REQUIRED } from "./submission-rules";

const DOCS = join(import.meta.dir, "../../../../fumadocs/content/docs");
const doc = (path: string) => readFileSync(join(DOCS, path), "utf8");
const page = doc("community/item-designer.mdx");
/** The table row of a kind (rows start with the kind's name in bold, `*` escaped). */
const row = (name: string) =>
	page
		.split("\n")
		.find((line) =>
			line.startsWith(`| **${name.replaceAll("*", "\\*")}** |`)
		) ?? "";

describe("item designer docs", () => {
	test("every sound kind with its longest length", () => {
		for (const kind of DESIGNER_KINDS.filter(isSoundKind)) {
			expect([kind.label, row(kind.label)]).toEqual([
				kind.label,
				expect.stringContaining(`**${kind.maxSeconds}** seconds`),
			]);
		}
	});

	test("every text kind with its character limit, and the name tag's bytes", () => {
		for (const kind of DESIGNER_KINDS.filter(isTextKind)) {
			const limit =
				kind.id === "prefix-divider"
					? `**1 to ${kind.text?.maxLength}**`
					: `**${kind.text?.maxLength}** characters`;
			expect([kind.label, row(kind.label)]).toEqual([
				kind.label,
				expect.stringContaining(limit),
			]);
		}
		for (const id of ["join-message", "leave-message", "join-team-message"]) {
			const kind = DESIGNER_KINDS.find((k) => k.id === id);
			expect(row(kind?.label ?? "")).toContain("Must contain `{name}`.");
		}
		expect(row("Name Tag")).toContain(`**${TAG_MAX_BYTES}** bytes`);
		expect(row("Name Tag")).toContain(`**${TAG_COLOR_BYTES}**`);
		expect(row("Name Dye")).toBeTruthy();
		expect(row("Chat Dye")).toBeTruthy();
	});

	test("the game's word filter, palette and divider symbols, word for word", () => {
		expect(page).toContain(`${BLOCKED_WORDS.join(", ")}.`);
		expect(page).toContain(
			`${ITEM_TEXT_PALETTE.map((c) => c.name).join(", ")}.`
		);
		expect(page).toContain(DIVIDER_SYMBOLS.map((s) => `\`${s}\``).join(" "));
	});

	test("file sizes, sample rates, upload limits and the gem requirement", () => {
		expect(page).toContain(
			`up to **${SOURCE_FILE_MAX_BYTES / 1024 / 1024} MB**`
		);
		expect(page).toContain(
			`**44.1 kHz** for cuts up to **${SOUND_SHORT_MAX_SECONDS} seconds**`
		);
		expect(page).toContain("**22.05 kHz**");
		expect(page).toContain(
			`upload **${AUDIO_UPLOADS_PER_HOUR}** sounds per hour`
		);
		expect(page).toContain(`after **${UNATTACHED_UPLOAD_TTL_HOURS}** hours`);
		expect(page).toContain(`at least **${SUBMISSION_GEMS_REQUIRED} gems**`);
	});

	test("the upload's body limit is in the API page; the page is in the menu", () => {
		expect(AUDIO_UPLOAD_BODY_LIMIT).toBe(1600 * 1024);
		expect(doc("api/index.mdx")).toContain(
			`**1600 KiB** for \`${AUDIO_UPLOAD_PATH}\``
		);
		const meta = JSON.parse(doc("community/meta.json")) as { pages: string[] };
		expect(meta.pages).toContain("item-designer");
	});
});
