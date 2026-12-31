// Client components import limits/helpers from these entry points; they must
// stay free of zod (and of any module that builds schemas at load time) so
// a constant does not pull a 29 kB gz zod chunk into a route.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { ARCADE_PLAY_RULES as arcadePlayRules } from "./arcade-play";
import { ARCADE_PLAY_RULES } from "./arcade-play-rules";
import {
	GLOBAL_CHANNEL as chatGlobal,
	CHAT_MESSAGE_MAX as chatMax,
} from "./chat";
import { CHAT_MESSAGE_MAX, GLOBAL_CHANNEL } from "./chat-limits";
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
import { POST_MAX_LENGTH as socialPost } from "./social";
import { POST_MAX_LENGTH } from "./social-limits";

const IMPORT_RE = /^(?:import|export)\s[^;]*?from\s+"([^"]+)";/gm;

describe("zod-free contract entry points", () => {
	for (const file of [
		"arcade-play-rules.ts",
		"art-contests.ts",
		"awards.ts",
		"bingo-rules.ts",
		"blackjack-rules.ts",
		"bot-exchange-limits.ts",
		"chat-limits.ts",
		"hunt-limits.ts",
		"collector-levels.ts",
		"colour-codes.ts",
		"comeback-codes.ts",
		"contract-time.ts",
		"contributor-levels.ts",
		"creator-code-limits.ts",
		"creator-limits.ts",
		"donor-levels.ts",
		"feed-kinds.ts",
		"feed-settings.ts",
		"fishing-catches.ts",
		"fishing-reel.ts",
		"maps-limits.ts",
		"item-text-rules.ts",
		"legend-health.ts",
		"link-cards.ts",
		"market-limits.ts",
		"member-card-limits.ts",
		"mine-rules.ts",
		"money.ts",
		"new-marks.ts",
		"news-limits.ts",
		"news-text.ts",
		"guilds-xp-rules.ts",
		"held-maps.ts",
		"play-live-paths.ts",
		"oauth-apps-limits.ts",
		"page-mentions.ts",
		"player-setting-types.ts",
		"plinko-rules.ts",
		"poker-ranks.ts",
		"poker-rules.ts",
		"profile-insight-limits.ts",
		"rebirth.ts",
		"referral-claim.ts",
		"request-id.ts",
		"reward-ticket-limits.ts",
		"rhythm-rules.ts",
		"roulette-rules.ts",
		"server-rotation-rules.ts",
		"servers-limits.ts",
		"site-choice-settings.ts",
		"social-limits.ts",
		"staff-server-place.ts",
		"strange-parts.ts",
		"tf2-shared/steam-id64.ts",
		"title-gradient-spec.ts",
		"title-ids.ts",
		"trade-reputation-limits.ts",
		"tug-of-war-rules.ts",
		"umc-cycle.ts",
		"umc-file.ts",
		"umc-options.ts",
		"voucher-discount.ts",
		"weekly-drops.ts",
		"welcome-boost-time.ts",
	]) {
		test(`${file} has no imports`, () => {
			const source = readFileSync(new URL(file, import.meta.url), "utf8");
			expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([]);
		});
	}

	test("the rebirth plan imports only the rules and the level curve", () => {
		const importsOf = (file: string) =>
			[
				...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
					IMPORT_RE
				),
			].map((m) => m[1]);
		expect(importsOf("rebirth-plan.ts")).toEqual([
			"./level-curve",
			"./rebirth",
		]);
		expect(importsOf("level-curve.ts")).toEqual(["./level-tiers"]);
		expect(importsOf("level-tiers.ts")).toEqual([]);
	});

	test("the rules of Mines and Slide import only the rules they stand on", () => {
		const importsOf = (file: string) =>
			[
				...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
					IMPORT_RE
				),
			].map((m) => m[1]);
		expect(importsOf("solo-rules.ts")).toEqual(["./crash-rules"]);
		expect(importsOf("mines-rules.ts")).toEqual([
			"./roulette-rules",
			"./solo-rules",
		]);
		expect(importsOf("slide-rules.ts")).toEqual([
			"./crash-rules",
			"./roulette-rules",
		]);
	});

	test("auction-rules.ts imports only ./market-exchange-limits (itself import free)", () => {
		const importsOf = (file: string) =>
			[
				...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
					IMPORT_RE
				),
			].map((m) => m[1]);
		expect(importsOf("auction-rules.ts")).toEqual(["./market-exchange-limits"]);
		expect(importsOf("market-exchange-limits.ts")).toEqual([]);
	});

	test("the live trade rules import only each other and ./market-limits (itself import free)", () => {
		const importsOf = (file: string) => [
			...new Set(
				[
					...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
						IMPORT_RE
					),
				].map((m) => m[1])
			),
		];
		expect(importsOf("live-trade-rules.ts")).toEqual(["./market-limits"]);
		expect(importsOf("live-trade-steps.ts")).toEqual([
			"./live-trade-rules",
			"./market-limits",
		]);
		expect(importsOf("live-trade-machine.ts")).toEqual([
			"./live-trade-rules",
			"./live-trade-steps",
		]);
	});

	test("guild-emblem-art.ts imports only ./guilds-limits (itself import free)", () => {
		const importsOf = (file: string) =>
			[
				...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
					IMPORT_RE
				),
			].map((m) => m[1]);
		expect(importsOf("guild-emblem-art.ts")).toEqual(["./guilds-limits"]);
		expect(importsOf("guilds-limits.ts")).toEqual([]);
	});

	test("name-tags.ts imports only ./colour-codes (itself import free)", () => {
		const source = readFileSync(
			new URL("name-tags.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./colour-codes",
		]);
	});

	test("strange-counters.ts imports only ./strange and ./strange-parts (both import free)", () => {
		const importsOf = (file: string) =>
			[
				...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
					IMPORT_RE
				),
			].map((m) => m[1]);
		expect(importsOf("strange-counters.ts")).toEqual([
			"./strange",
			"./strange-parts",
		]);
		expect(importsOf("strange.ts")).toEqual([]);
	});

	test("item-styles.ts imports only ./item-tags, and that only ./colour-codes (itself import free) and ./pets (types only)", () => {
		const importsOf = (file: string) =>
			[
				...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(
					IMPORT_RE
				),
			].map((m) => m[1]);
		expect(importsOf("item-styles.ts")).toEqual(["./item-tags"]);
		expect(importsOf("item-tags.ts")).toEqual(["./colour-codes", "./pets"]);
		const pets = readFileSync(new URL("pets.ts", import.meta.url), "utf8");
		for (const match of pets.matchAll(IMPORT_RE)) {
			expect(match[0]).toStartWith("import type ");
		}
	});

	test("crash-rules.ts imports only ./roulette-rules (itself import free)", () => {
		const source = readFileSync(
			new URL("crash-rules.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./roulette-rules",
		]);
	});

	test("poker-pots.ts imports only ./poker-ranks and ./poker-rules (both import free)", () => {
		const source = readFileSync(
			new URL("poker-pots.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./poker-ranks",
			"./poker-rules",
		]);
	});

	test("player-settings.ts imports only ./feed-settings, ./player-setting-types, ./plus-chat-settings, ./server-choice-settings, ./site-choice-settings and ./sound-settings (none imports zod)", () => {
		const source = readFileSync(
			new URL("player-settings.ts", import.meta.url),
			"utf8"
		);
		const sources = new Set([...source.matchAll(IMPORT_RE)].map((m) => m[1]));
		expect([...sources]).toEqual([
			"./feed-settings",
			"./player-setting-types",
			"./plus-chat-settings",
			"./server-choice-settings",
			"./site-choice-settings",
			"./sound-settings",
		]);
	});

	test("setting-dates.ts imports types only", () => {
		const source = readFileSync(
			new URL("setting-dates.ts", import.meta.url),
			"utf8"
		);
		for (const match of source.matchAll(IMPORT_RE)) {
			expect(match[0]).toStartWith("import type ");
		}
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

	test("staff-map-pools.ts imports only ./held-maps, ./maps-limits, ./staff-server-place and ./umc-cycle (all import free)", () => {
		const source = readFileSync(
			new URL("staff-map-pools.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./held-maps",
			"./maps-limits",
			"./staff-server-place",
			"./umc-cycle",
		]);
	});

	test("multimod-pool.ts imports only ./staff-map-pools, ./umc-file and ./umc-options", () => {
		const source = readFileSync(
			new URL("multimod-pool.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./staff-map-pools",
			"./umc-file",
			"./umc-options",
		]);
	});

	for (const file of [
		"check-fix.ts",
		"keyvalues.ts",
		"mission-attributes.ts",
		"mission-checks.ts",
		"mission-rules.ts",
		"mission-safety.ts",
		"mission.ts",
		"pop-export.ts",
		"pop-import.ts",
		"stock-keys.ts",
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

	test("fishing-rules.ts imports only ./fishing-catches and ./fishing-reel", () => {
		const source = readFileSync(
			new URL("fishing-rules.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./fishing-catches",
			"./fishing-reel",
		]);
	});

	test("sponsored-map-uploads.ts imports values from ./staff-map-adds only", () => {
		const source = readFileSync(
			new URL("sponsored-map-uploads.ts", import.meta.url),
			"utf8"
		);
		const values = [...source.matchAll(IMPORT_RE)].filter(
			(m) => !m[0].startsWith("import type ")
		);
		expect(values.map((m) => m[1])).toEqual(["./staff-map-adds"]);
	});

	test("sponsored-plugin-uploads.ts imports values from ./plugin-upload-paths only", () => {
		const source = readFileSync(
			new URL("sponsored-plugin-uploads.ts", import.meta.url),
			"utf8"
		);
		const values = [...source.matchAll(IMPORT_RE)].filter(
			(m) => !m[0].startsWith("import type ")
		);
		expect(values.map((m) => m[1])).toEqual(["./plugin-upload-paths"]);
	});

	test("tf2-player-query.ts imports only the Steam ID check (import free)", () => {
		const source = readFileSync(
			new URL("tf2-player-query.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([
			"./tf2-shared/steam-id64",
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
		expect(arcadePlayRules).toBe(ARCADE_PLAY_RULES);
		expect(chatMax).toBe(CHAT_MESSAGE_MAX);
		expect(chatGlobal).toBe(GLOBAL_CHANNEL);
		expect(marketMax).toBe(MYSTERYBOX_MAX_ITEMS);
		expect(marketTradeMessage).toBe(TRADE_MESSAGE_MAX);
		expect(socialPost).toBe(POST_MAX_LENGTH);
		expect(serversPingTarget).toBe(pingTarget);
		expect(historyFormatSerial).toBe(formatSerial);
		expect(mapsModeOfMap).toBe(modeOfMap);
		expect(commerceDollars).toBe(dollarsToCents);
		expect(dollarsToCents("$1,000.25")).toBe(100_025);
		expect(gemsToUsd(10_000)).toBeCloseTo(0.4);
	});
});
