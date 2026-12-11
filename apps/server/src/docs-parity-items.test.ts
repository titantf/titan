// The text items page (economy/text-items.mdx) quotes the limits and timings
// of @hype/contracts/item-effects and the free starter Chat Bubbles; this
// suite keeps it in step. Pure: no database.
import { describe, expect, test } from "bun:test";

import {
	CHAT_BUBBLE_COOLDOWN_SECONDS,
	CHAT_BUBBLE_RANGE,
	CHAT_BUBBLE_SECONDS,
	DEATH_CARD_SECONDS,
	ITEM_EFFECTS,
	JOIN_LEAVE_COOLDOWN_SECONDS,
	TEAM_MESSAGE_COOLDOWN_SECONDS,
} from "@hype/contracts/item-effects";

import { doc } from "./testing/docs";

const page = doc("economy/text-items.mdx");

describe("text items docs quote the item-effects limits", () => {
	test("every type with its longest text", () => {
		const rows = page.split("\n");
		for (const spec of ITEM_EFFECTS) {
			// The table escapes the asterisks of "*DEAD* Tag".
			const label = spec.label.replaceAll("*", "\\*");
			const longest =
				spec.kind === "divider"
					? `1 to ${spec.maxLength} symbols`
					: `${spec.maxLength} characters`;
			const row = rows.find((r) => r.startsWith(`| ${label} |`));
			expect(row).toBeDefined();
			expect(row?.endsWith(`| ${longest} |`)).toBe(true);
		}
	});

	test("timings of messages, death cards and chat bubbles", () => {
		expect(JOIN_LEAVE_COOLDOWN_SECONDS).toBe(120);
		expect(page).toContain("at most once every 2 minutes per player");
		expect(page).toContain(
			`at most once every ${TEAM_MESSAGE_COOLDOWN_SECONDS} seconds per player`
		);
		expect(page).toContain(`for ${DEATH_CARD_SECONDS} seconds`);
		expect(page).toContain(`for **${CHAT_BUBBLE_SECONDS} seconds**`);
		expect(page).toContain(
			`within about **${CHAT_BUBBLE_RANGE.toLocaleString("en-US")} units**`
		);
		expect(page).toContain(
			`One bubble every **${CHAT_BUBBLE_COOLDOWN_SECONDS} seconds**`
		);
	});

	test("the !cb commands match the plugin's names", () => {
		for (const name of ["!cb", "!bubble", "!bubbles", "!chatbubble"]) {
			expect(page).toContain(`\`${name}\``);
		}
		expect(page).toContain('bind f1 "sm_cb 1"');
	});
});
