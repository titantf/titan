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
		"contributor-levels.ts",
		"creator-limits.ts",
		"donor-levels.ts",
		"feed-settings.ts",
		"maps-limits.ts",
		"item-text-rules.ts",
		"link-cards.ts",
		"market-limits.ts",
		"money.ts",
		"news-limits.ts",
		"news-text.ts",
		"held-maps.ts",
		"player-setting-types.ts",
		"rebirth.ts",
		"request-id.ts",
		"servers-limits.ts",
		"social-limits.ts",
		"staff-server-place.ts",
		"umc-cycle.ts",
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

	test("player-settings.ts imports only ./feed-settings and ./player-setting-types (both import free)", () => {
		const source = readFileSync(
			new URL("player-settings.ts", import.meta.url),
			"utf8"
		);
		const sources = new Set([...source.matchAll(IMPORT_RE)].map((m) => m[1]));
		expect([...sources]).toEqual(["./feed-settings", "./player-setting-types"]);
	});

	test("role-levels.ts imports only the contributor and donor levels (both import free)", () => {
		const source = readFileSync(
			new URL("role-levels.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./contributor-levels",
			"./donor-levels",
		]);
	});

	test("staff-map-pools.ts imports only ./held-maps, ./staff-server-place and ./umc-cycle (all import free)", () => {
		const source = readFileSync(
			new URL("staff-map-pools.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./held-maps",
			"./staff-server-place",
			"./umc-cycle",
		]);
	});

	for (const file of [
		"keyvalues.ts",
		"mission-attributes.ts",
		"mission-checks.ts",
		"mission-rules.ts",
		"mission-safety.ts",
		"mission.ts",
		"pop-export.ts",
		"pop-import.ts",
	]) {
		test(`mvm/${file} imports only its siblings`, () => {
			const source = readFileSync(
				new URL(`mvm/${file}`, import.meta.url),
				"utf8"
			);
			for (const match of source.matchAll(IMPORT_RE)) {
				expect(match[1]).toStartWith("./");
			}
		});
	}

	test("mission-submissions.ts imports types only", () => {
		const source = readFileSync(
			new URL("mission-submissions.ts", import.meta.url),
			"utf8"
		);
		for (const match of source.matchAll(IMPORT_RE)) {
			expect(match[0]).toStartWith("import type ");
		}
	});

	test("staff-map-adds.ts imports only ./held-maps, ./staff-map-pools and ./staff-mission-pools", () => {
		const source = readFileSync(
			new URL("staff-map-adds.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./held-maps",
			"./staff-map-pools",
			"./staff-mission-pools",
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
