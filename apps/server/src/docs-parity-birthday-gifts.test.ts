// The birthdays docs page quotes the birthday gift rules: each number on it
// is compared with the constant the server enforces (docs/CONVENTIONS.md
// "Runtime testing"). Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	BIRTHDAY_GIFT_MAX_ITEMS,
	BIRTHDAY_GIFT_NOTE_MAX,
	BIRTHDAY_GIFT_WINDOW_DAYS,
} from "@hype/contracts/birthday-gifts";
import { FRIEND_MIN_AGE_DAYS } from "@hype/contracts/friends";

const page = readFileSync(
	join(import.meta.dir, "../../fumadocs/content/docs/community/birthdays.mdx"),
	"utf8"
).replaceAll("\r\n", "\n");

describe("birthdays docs quote the gift rules", () => {
	test("friends for at least FRIEND_MIN_AGE_DAYS days", () => {
		expect(page).toContain(`for at least **${FRIEND_MIN_AGE_DAYS} days**`);
	});

	test("the gift window", () => {
		expect(page).toContain(
			`**on your friend's birthday and for ${BIRTHDAY_GIFT_WINDOW_DAYS} days after it**`
		);
	});

	test("what a gift holds", () => {
		expect(page).toContain(`**1 to ${BIRTHDAY_GIFT_MAX_ITEMS} items**`);
		expect(page).toContain("**items only**");
	});

	test("the note", () => {
		expect(page).toContain(
			`**note of up to ${BIRTHDAY_GIFT_NOTE_MAX} characters**`
		);
	});

	test("once per birthday, never expires", () => {
		expect(page).toContain("**one gift per friend per birthday**");
		expect(page).toContain("Presents **never expire**");
	});
});
