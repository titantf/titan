// Guild models: the unique indexes that carry the rules (one guild per
// player, one invite or request per guild and player, unique tag and
// case-insensitive name) and the enums taken from the shared contract.
import { describe, expect, test } from "bun:test";
import { GUILD_COLORS, GUILD_EMBLEMS } from "@hype/contracts/guilds-limits";
import {
	GUILD_BASE_SEATS,
	GUILD_MAX_SEATS,
} from "@hype/contracts/guilds-rules";

import {
	GuildInviteLogModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
} from "./guilds";

type IndexSpec = [Record<string, unknown>, Record<string, unknown>];

const uniqueKeys = (indexes: IndexSpec[]) =>
	indexes
		.filter(([, options]) => options.unique === true)
		.map(([fields]) => Object.keys(fields).join(","));

describe("guild models", () => {
	test("unique indexes carry the membership rules", () => {
		expect(uniqueKeys(GuildModel.schema.indexes() as IndexSpec[])).toEqual(
			expect.arrayContaining(["nameKey", "tag"])
		);
		expect(
			uniqueKeys(GuildMemberModel.schema.indexes() as IndexSpec[])
		).toContain("userId");
		expect(
			uniqueKeys(GuildPendingModel.schema.indexes() as IndexSpec[])
		).toContain("guildId,userId");
	});

	test("look-alike keys are unique, partial so rows from before them still index", () => {
		const indexes = GuildModel.schema.indexes() as IndexSpec[];
		expect(uniqueKeys(indexes)).toEqual(
			expect.arrayContaining(["nameLookKey", "tagLookKey"])
		);
		for (const field of ["nameLookKey", "tagLookKey"]) {
			const spec = indexes.find(([fields]) => Object.keys(fields)[0] === field);
			expect(spec?.[1].partialFilterExpression).toEqual({
				[field]: { $type: "string" },
			});
		}
	});

	test("invite log rows expire through a TTL index", () => {
		const ttl = (GuildInviteLogModel.schema.indexes() as IndexSpec[]).find(
			([fields]) => Object.keys(fields).join(",") === "expiresAt"
		);
		expect(ttl?.[1].expireAfterSeconds).toBe(0);
		const bad = new GuildInviteLogModel({
			expiresAt: new Date(),
			guildId: "0123456789abcdef01234567",
			kind: "spam",
			userId: "0123456789abcdef01234568",
		});
		expect(Object.keys(bad.validateSync()?.errors ?? {})).toEqual(["kind"]);
	});

	test("pending rows expire through a TTL index", () => {
		const ttl = (GuildPendingModel.schema.indexes() as IndexSpec[]).find(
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
		const ok = new GuildModel({
			...base,
			color: GUILD_COLORS[0],
			emblem: GUILD_EMBLEMS[0],
		});
		expect(ok.validateSync()).toBeUndefined();
		const bad = new GuildModel({
			...base,
			color: "#123456",
			emblem: "smiley",
		});
		const errors = bad.validateSync()?.errors ?? {};
		expect(Object.keys(errors).sort()).toEqual(["color", "emblem"]);
	});

	test("seats start at the base and stay inside base and max", () => {
		const base = {
			color: GUILD_COLORS[0],
			emblem: GUILD_EMBLEMS[0],
			name: "Blue Team",
			nameKey: "blue team",
			ownerId: "0123456789abcdef01234567",
			tag: "BLU",
		};
		expect(new GuildModel(base).seats).toBe(GUILD_BASE_SEATS);
		expect(
			new GuildModel({ ...base, seats: GUILD_MAX_SEATS }).validateSync()
		).toBeUndefined();
		for (const seats of [GUILD_BASE_SEATS - 1, GUILD_MAX_SEATS + 1]) {
			const errors = new GuildModel({ ...base, seats }).validateSync()?.errors;
			expect(Object.keys(errors ?? {})).toEqual(["seats"]);
		}
	});

	test("ranks are owner, officer, member", () => {
		const member = new GuildMemberModel({
			guildId: "0123456789abcdef01234567",
			rank: "captain",
			userId: "0123456789abcdef01234568",
		});
		expect(Object.keys(member.validateSync()?.errors ?? {})).toEqual(["rank"]);
	});
});
