/// <reference types="bun" />
/**
 * Inputs whose server limit lives in @hype/contracts take it from there, so a
 * changed limit cannot drift silently (quality-web-types-and-limits-not-from-contracts).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	MYSTERYBOX_MESSAGE_MAX,
	MYSTERYBOX_NAME_MAX,
	TRADE_MESSAGE_MAX,
} from "@hype/contracts/market-limits";
import { PLAYER_CONTRACT_LIMITS } from "@hype/contracts/player-contract-rules";
import { PROFILE_COMMENT_MAX_LENGTH } from "@hype/contracts/social-limits";

const COMPONENTS = join(import.meta.dir, "../components");

const CASES: [file: string, constant: string, value: number][] = [
	[
		"market/offer-builder/offer-builder.tsx",
		"TRADE_MESSAGE_MAX",
		TRADE_MESSAGE_MAX,
	],
	["market/mysterybox-dialogs.tsx", "MYSTERYBOX_NAME_MAX", MYSTERYBOX_NAME_MAX],
	[
		"market/mysterybox-dialogs.tsx",
		"MYSTERYBOX_MESSAGE_MAX",
		MYSTERYBOX_MESSAGE_MAX,
	],
	[
		"social/profile-wall.tsx",
		"PROFILE_COMMENT_MAX_LENGTH",
		PROFILE_COMMENT_MAX_LENGTH,
	],
	[
		"player-contracts/designer/fields.tsx",
		"L.nameMax",
		PLAYER_CONTRACT_LIMITS.nameMax,
	],
	[
		"player-contracts/designer/fields.tsx",
		"L.descriptionMax",
		PLAYER_CONTRACT_LIMITS.descriptionMax,
	],
];

describe("input limits come from @hype/contracts", () => {
	for (const [file, constant, value] of CASES) {
		test(`${file} uses ${constant}`, () => {
			const source = readFileSync(join(COMPONENTS, file), "utf8");
			expect(source).toContain(`maxLength={${constant}}`);
			expect(source).not.toContain(`maxLength={${value}}`);
		});
	}

	test("admin response types are not redefined in web", () => {
		expect(() =>
			readFileSync(join(COMPONENTS, "admin/types.ts"), "utf8")
		).toThrow();
	});
});
