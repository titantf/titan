// Faction rule table and input schemas: the server enforces these and the
// web hides buttons with them, so the table is pinned cell by cell.
import { describe, expect, test } from "bun:test";

import {
	createFactionSchema,
	factionNameSchema,
	factionTagSchema,
	newFactionTagSchema,
	staffFactionRenameSchema,
	updateFactionSchema,
} from "./factions";
import type { FactionAction } from "./factions-limits";
import { canKickRank, FACTION_RANKS, factionCan } from "./factions-limits";

describe("faction permissions", () => {
	test("rank table", () => {
		const table: Record<FactionAction, string[]> = {
			disband: ["owner"],
			edit: ["owner"],
			invite: ["owner", "officer"],
			leave: ["officer", "member"],
			promote: ["owner"],
			requests: ["owner", "officer"],
			transfer: ["owner"],
		};
		for (const [action, allowed] of Object.entries(table)) {
			for (const rank of FACTION_RANKS) {
				expect(factionCan(rank, action as FactionAction)).toBe(
					allowed.includes(rank)
				);
			}
			expect(factionCan(null, action as FactionAction)).toBe(false);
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

describe("faction input schemas", () => {
	test("tags are trimmed, upper-cased, 2 to 5 letters or digits", () => {
		expect(factionTagSchema.parse(" ab1 ")).toBe("AB1");
		for (const bad of ["a", "abcdef", "a-b", "ab c", "äb"]) {
			expect(factionTagSchema.safeParse(bad).success).toBe(false);
		}
	});

	test("reserved tags are refused for new factions only", () => {
		expect(factionTagSchema.parse("admin")).toBe("ADMIN");
		expect(newFactionTagSchema.safeParse("admin").success).toBe(false);
		expect(newFactionTagSchema.safeParse("Staff").success).toBe(false);
	});

	test("names: letters, digits, single spaces, 3 to 32 characters", () => {
		expect(factionNameSchema.parse("  The   Red  Team ")).toBe("The Red Team");
		for (const bad of ["ab", "x".repeat(33), "Bad!", "under_score", "émoji"]) {
			expect(factionNameSchema.safeParse(bad).success).toBe(false);
		}
	});

	test("create defaults and palette", () => {
		const parsed = createFactionSchema.parse({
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
			createFactionSchema.safeParse({ ...parsed, color: "red" }).success
		).toBe(false);
	});

	test("an update or a staff rename must change something", () => {
		expect(updateFactionSchema.safeParse({}).success).toBe(false);
		expect(updateFactionSchema.safeParse({ joinMode: "open" }).success).toBe(
			true
		);
		expect(
			staffFactionRenameSchema.safeParse({ reason: "because" }).success
		).toBe(false);
		expect(
			staffFactionRenameSchema.safeParse({ reason: "because", tag: "ok1" })
				.success
		).toBe(true);
		expect(staffFactionRenameSchema.safeParse({ tag: "ok1" }).success).toBe(
			false
		);
	});
});
