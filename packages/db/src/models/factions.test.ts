// Faction models: the unique indexes that carry the rules (one faction per
// player, one invite or request per faction and player, unique tag and
// case-insensitive name) and the enums taken from the shared contract.
import { describe, expect, test } from "bun:test";
import {
	FACTION_COLORS,
	FACTION_EMBLEMS,
} from "@hype/contracts/factions-limits";

import {
	FactionMemberModel,
	FactionModel,
	FactionPendingModel,
} from "./factions";

type IndexSpec = [Record<string, unknown>, Record<string, unknown>];

const uniqueKeys = (indexes: IndexSpec[]) =>
	indexes
		.filter(([, options]) => options.unique === true)
		.map(([fields]) => Object.keys(fields).join(","));

describe("faction models", () => {
	test("unique indexes carry the membership rules", () => {
		expect(uniqueKeys(FactionModel.schema.indexes() as IndexSpec[])).toEqual(
			expect.arrayContaining(["nameKey", "tag"])
		);
		expect(
			uniqueKeys(FactionMemberModel.schema.indexes() as IndexSpec[])
		).toContain("userId");
		expect(
			uniqueKeys(FactionPendingModel.schema.indexes() as IndexSpec[])
		).toContain("factionId,userId");
	});

	test("pending rows expire through a TTL index", () => {
		const ttl = (FactionPendingModel.schema.indexes() as IndexSpec[]).find(
			([fields]) => Object.keys(fields).join(",") === "expiresAt"
		);
		expect(ttl?.[1].expireAfterSeconds).toBe(0);
	});

	test("colour and emblem only accept the shared lists", () => {
		const base = {
			name: "Red Team",
			nameKey: "red team",
			ownerId: "0123456789abcdef01234567",
			tag: "RED",
		};
		const ok = new FactionModel({
			...base,
			color: FACTION_COLORS[0],
			emblem: FACTION_EMBLEMS[0],
		});
		expect(ok.validateSync()).toBeUndefined();
		const bad = new FactionModel({
			...base,
			color: "#123456",
			emblem: "smiley",
		});
		const errors = bad.validateSync()?.errors ?? {};
		expect(Object.keys(errors).sort()).toEqual(["color", "emblem"]);
	});

	test("ranks are owner, officer, member", () => {
		const member = new FactionMemberModel({
			factionId: "0123456789abcdef01234567",
			rank: "captain",
			userId: "0123456789abcdef01234568",
		});
		expect(Object.keys(member.validateSync()?.errors ?? {})).toEqual(["rank"]);
	});
});
