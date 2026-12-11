import { describe, expect, test } from "bun:test";

import {
	equippedSchema,
	fromPlayerItems,
	PlayerItemsError,
	TF_CLASSES,
} from "../src";
import {
	DEEP_PURPLE,
	FIXTURE_STEAM_ID,
	playerItemsAnswer,
	privateAnswer,
	TEAM_SPIRIT,
	unknownSteamIdAnswer,
} from "./player-items.fixture";

const fetchedAt = new Date("2026-11-30T12:00:00.000Z");
const read = (json: unknown) =>
	fromPlayerItems(json, { fetchedAt, steamId: FIXTURE_STEAM_ID });

describe("fromPlayerItems", () => {
	const equipped = read(playerItemsAnswer);

	test("answers the contract, with every class present", () => {
		expect(equippedSchema.parse(equipped)).toEqual(equipped);
		expect(Object.keys(equipped.classes).sort()).toEqual(
			[...TF_CLASSES].sort()
		);
		expect(equipped.private).toBe(false);
		expect(equipped.steamId).toBe(FIXTURE_STEAM_ID);
		expect(equipped.fetchedAt).toBe("2026-11-30T12:00:00.000Z");
	});

	test("puts an item on every class that has it equipped", () => {
		const teamCaptain = {
			defindex: 378,
			paint: { blu: TEAM_SPIRIT.blu, red: TEAM_SPIRIT.red },
			quality: 6,
		};
		expect(equipped.classes.soldier.head).toEqual(teamCaptain);
		expect(equipped.classes.demoman.head).toEqual(teamCaptain);
	});

	test("keeps the first item Steam lists for a position", () => {
		expect(equipped.classes.soldier.head?.defindex).toBe(378);
	});

	test("lists each class's items in loadout order, whatever Steam's order", () => {
		expect(Object.keys(equipped.classes.soldier)).toEqual(["primary", "head"]);
		expect(Object.keys(equipped.classes.engineer)).toEqual(["head", "misc"]);
	});

	test("reads killstreak tier and sheen", () => {
		expect(equipped.classes.soldier.primary).toEqual({
			defindex: 205,
			killstreak: 3,
			quality: 11,
			sheen: 4,
		});
	});

	test("reads australium", () => {
		expect(equipped.classes.demoman.primary).toEqual({
			australium: true,
			defindex: 206,
			quality: 11,
		});
	});

	test("reads the unusual effect, a one-colour paint and the style field", () => {
		expect(equipped.classes.engineer.head).toEqual({
			defindex: 332,
			effect: 13,
			paint: { blu: DEEP_PURPLE, red: DEEP_PURPLE },
			quality: 5,
			style: 1,
		});
	});

	test("lets the style override attribute win over the style field", () => {
		expect(equipped.classes.engineer.misc?.style).toBe(2);
	});

	test("trims the custom name", () => {
		expect(equipped.classes.heavy.primary).toEqual({
			customName: "Sasha's Big Sister",
			defindex: 202,
			killstreak: 1,
			quality: 11,
		});
	});

	test("skips taunts, the action slot, unknown classes and malformed items", () => {
		expect(equipped.classes.spy).toEqual({
			building: { defindex: 735, quality: 6 },
		});
		expect(equipped.classes.scout).toEqual({});
	});

	test("never passes item ids or trade data on", () => {
		const text = JSON.stringify(equipped);
		for (const field of ["9000000001", "inventory", "original_id", "origin"]) {
			expect(text).not.toContain(field);
		}
	});

	test("cuts a long custom name to the contract's limit", () => {
		const long = read({
			result: {
				items: [
					{
						custom_name: "x".repeat(300),
						defindex: 1,
						equipped: [{ class: 1, slot: 2 }],
						quality: 6,
					},
				],
				status: 1,
			},
		});
		expect(equippedSchema.safeParse(long).success).toBe(true);
		expect(long.classes.scout.melee?.customName).toHaveLength(100);
	});
});

describe("fromPlayerItems statuses", () => {
	test("status 15 is a private backpack with nothing worn", () => {
		const equipped = read(privateAnswer);
		expect(equipped.private).toBe(true);
		expect(equippedSchema.parse(equipped)).toEqual(equipped);
		for (const tfClass of TF_CLASSES) {
			expect(equipped.classes[tfClass]).toEqual({});
		}
	});

	/** The status of the PlayerItemsError reading json throws. */
	function thrownStatus(json: unknown): number | null | "nothing thrown" {
		try {
			read(json);
		} catch (error) {
			if (error instanceof PlayerItemsError) {
				return error.status;
			}
			throw error;
		}
		return "nothing thrown";
	}

	test("other statuses throw with the status", () => {
		expect(thrownStatus(unknownSteamIdAnswer)).toBe(18);
		expect(thrownStatus({ result: { status: 8 } })).toBe(8);
	});

	test("a body that is not an answer throws with status null", () => {
		for (const body of [null, "Bad Gateway", { result: {} }, { items: [] }]) {
			expect(thrownStatus(body)).toBeNull();
		}
	});

	test("status 1 with no items is an empty loadout", () => {
		const equipped = read({ result: { status: 1 } });
		expect(equipped.private).toBe(false);
		expect(equipped.classes.medic).toEqual({});
	});
});
