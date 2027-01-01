// Guild rule table and input schemas: the server enforces these and the
// web hides buttons with them, so the table is pinned cell by cell.
import { describe, expect, test } from "bun:test";

import {
	createGuildSchema,
	guildNameSchema,
	guildTagSchema,
	newGuildTagSchema,
	staffGuildRenameSchema,
	updateGuildSchema,
} from "./guilds";
import {
	canKickRank,
	GUILD_RANKS,
	type GuildAction,
	guildCan,
} from "./guilds-limits";

describe("guild permissions", () => {
	test("rank table", () => {
		const table: Record<GuildAction, string[]> = {
			contracts: ["owner", "officer"],
			disband: ["owner"],
			edit: ["owner"],
			events: ["owner", "officer"],
			invite: ["owner", "officer"],
			land: ["owner", "officer"],
			leave: ["officer", "member"],
			moderate: ["owner", "officer"],
			pool: ["owner", "officer"],
			post: ["owner", "officer", "member"],
			promote: ["owner"],
			requests: ["owner", "officer"],
			transfer: ["owner"],
		};
		for (const [action, allowed] of Object.entries(table)) {
			for (const rank of GUILD_RANKS) {
				expect(guildCan(rank, action as GuildAction)).toBe(
					allowed.includes(rank)
				);
			}
			expect(guildCan(null, action as GuildAction)).toBe(false);
		}
	});

	test("kick rule", () => {
		expect(canKickRank("owner", "officer")).toBe(true);
		expect(canKickRank("owner", "member")).toBe(true);
		expect(canKickRank("owner", "owner")).toBe(false);
		expect(canKickRank("officer", "member")).toBe(true);
		expect(canKickRank("officer", "officer")).toBe(false);
		expect(canKickRank("officer", "owner")).toBe(false);
		expect(canKickRank("member", "member")).toBe(false);
		expect(canKickRank(null, "member")).toBe(false);
	});
});

describe("guild input schemas", () => {
	test("tags are trimmed, upper-cased, 2 to 5 letters or digits", () => {
		expect(guildTagSchema.parse(" ab1 ")).toBe("AB1");
		for (const bad of ["a", "abcdef", "a-b", "ab c", "äb"]) {
			expect(guildTagSchema.safeParse(bad).success).toBe(false);
		}
	});

	test("reserved tags are refused for new guilds only", () => {
		expect(guildTagSchema.parse("admin")).toBe("ADMIN");
		expect(newGuildTagSchema.safeParse("admin").success).toBe(false);
		expect(newGuildTagSchema.safeParse("Staff").success).toBe(false);
	});

	test("names: letters, digits, single spaces, 3 to 32 characters", () => {
		expect(guildNameSchema.parse("  The   Red  Team ")).toBe("The Red Team");
		for (const bad of ["ab", "x".repeat(33), "Bad!", "under_score", "émoji"]) {
			expect(guildNameSchema.safeParse(bad).success).toBe(false);
		}
	});

	test("create defaults and palette", () => {
		const parsed = createGuildSchema.parse({
			color: "#ef4444",
			emblem: "crown",
			name: "Kings",
			tag: "kng",
		});
		expect(parsed).toMatchObject({
			description: "",
			joinMode: "request",
			tag: "KNG",
		});
		expect(
			createGuildSchema.safeParse({ ...parsed, color: "red" }).success
		).toBe(false);
	});

	test("an update or a staff rename must change something", () => {
		expect(updateGuildSchema.safeParse({}).success).toBe(false);
		expect(updateGuildSchema.safeParse({ joinMode: "open" }).success).toBe(
			true
		);
		expect(
			staffGuildRenameSchema.safeParse({ reason: "because" }).success
		).toBe(false);
		expect(
			staffGuildRenameSchema.safeParse({ reason: "because", tag: "ok1" })
				.success
		).toBe(true);
		expect(staffGuildRenameSchema.safeParse({ tag: "ok1" }).success).toBe(
			false
		);
	});
});
