// Client components import limits/helpers from these entry points; they must
// stay free of zod (and of any module that builds schemas at load time) so
// a constant does not pull a 29 kB gz zod chunk into a route.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	GLOBAL_CHANNEL as chatGlobal,
	LFG_TITLE_MAX as chatLfgTitle,
	CHAT_MESSAGE_MAX as chatMax,
} from "./chat";
import { CHAT_MESSAGE_MAX, GLOBAL_CHANNEL, LFG_TITLE_MAX } from "./chat-limits";
import { dollarsToCents as commerceDollars } from "./commerce";
import { formatSerial as historyFormatSerial } from "./item-history";
import { formatSerial } from "./item-history-limits";
import { modeOfMap as mapsModeOfMap } from "./maps";
import { modeOfMap } from "./maps-limits";
import {
	MYSTERYBOX_MAX_ITEMS as marketMax,
	TRADE_MESSAGE_MAX as marketTradeMessage,
} from "./market";
import { MYSTERYBOX_MAX_ITEMS, TRADE_MESSAGE_MAX } from "./market-limits";
import { dollarsToCents, gemsToUsd } from "./money";
import { pingTarget as serversPingTarget } from "./servers";
import { pingTarget } from "./servers-limits";
import { PROFILE_COMMENT_MAX_LENGTH as socialProfileComment } from "./social";
import { PROFILE_COMMENT_MAX_LENGTH } from "./social-limits";

const IMPORT_RE = /^(?:import|export)\s[^;]*?from\s+"([^"]+)";/gm;

describe("zod-free contract entry points", () => {
	for (const file of [
		"chat-limits.ts",
		"collector-levels.ts",
		"colour-codes.ts",
		"contract-time.ts",
		"creator-limits.ts",
		"maps-limits.ts",
		"item-text-rules.ts",
		"market-limits.ts",
		"money.ts",
		"news-limits.ts",
		"news-text.ts",
		"request-id.ts",
		"servers-limits.ts",
		"social-limits.ts",
	]) {
		test(`${file} has no imports`, () => {
			const source = readFileSync(new URL(file, import.meta.url), "utf8");
			expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([]);
		});
	}

	test("name-tags.ts imports only ./colour-codes (itself import free)", () => {
		const source = readFileSync(
			new URL("name-tags.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./colour-codes",
		]);
	});

	test("item-history-limits.ts imports types only", () => {
		const source = readFileSync(
			new URL("item-history-limits.ts", import.meta.url),
			"utf8"
		);
		for (const match of source.matchAll(IMPORT_RE)) {
			expect(match[0]).toStartWith("import type ");
		}
	});

	test("schema modules re-export the same values", () => {
		expect(chatMax).toBe(CHAT_MESSAGE_MAX);
		expect(chatGlobal).toBe(GLOBAL_CHANNEL);
		expect(chatLfgTitle).toBe(LFG_TITLE_MAX);
		expect(marketMax).toBe(MYSTERYBOX_MAX_ITEMS);
		expect(marketTradeMessage).toBe(TRADE_MESSAGE_MAX);
		expect(socialProfileComment).toBe(PROFILE_COMMENT_MAX_LENGTH);
		expect(serversPingTarget).toBe(pingTarget);
		expect(historyFormatSerial).toBe(formatSerial);
		expect(mapsModeOfMap).toBe(modeOfMap);
		expect(commerceDollars).toBe(dollarsToCents);
		expect(dollarsToCents("$1,000.25")).toBe(100_025);
		expect(gemsToUsd(10_000)).toBeCloseTo(0.4);
	});
});
