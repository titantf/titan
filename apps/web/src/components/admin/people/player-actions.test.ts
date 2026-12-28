import { describe, expect, test } from "bun:test";
import type { AdminUserDetail } from "@hype/contracts/admin";

import {
	canModerate,
	playerActions,
	roleDialogCurrent,
} from "./player-actions";

const DAY = 86_400_000;
const until = (days: number) => new Date(Date.now() + days * DAY).toISOString();

type Player = Parameters<typeof playerActions>[0];

function player({
	accountMove = null as AdminUserDetail["accountMove"],
	banExpires = null as string | null,
	banned = false,
	plusLifetime = false,
	plusUntil = null as string | null,
	role = "user",
	serverBan = undefined as AdminUserDetail["serverBan"],
} = {}): Player {
	return {
		accountMove,
		profile: { plusLifetime, plusUntil },
		serverBan,
		staff: null,
		user: { banExpires, banned, id: "player", role },
	} as unknown as Player;
}

const as = (role: string, id = "staff") => ({ id, role });

describe("who may be banned from a report (#2066)", () => {
	const user = (role: string) => ({ user: { id: "player", role } });

	test("only players below your own role, an owner everybody", () => {
		expect(canModerate(user("user"), as("mod"))).toBe(true);
		expect(canModerate(user("mod"), as("mod"))).toBe(false);
		expect(canModerate(user("admin"), as("mod"))).toBe(false);
		expect(canModerate(user("root"), as("root"))).toBe(true);
	});

	test("never yourself", () => {
		expect(canModerate(user("user"), as("root", "player"))).toBe(false);
	});
});

describe("the role the role window starts from (#2067)", () => {
	test("a player has none, staff keep their record", () => {
		expect(roleDialogCurrent(player())).toBeNull();
		const staff = { flags: "z", role: "mod" } as AdminUserDetail["staff"];
		expect(roleDialogCurrent({ ...player({ role: "mod" }), staff })).toBe(
			staff
		);
	});

	test("a role with no staff record covers every server", () => {
		expect(roleDialogCurrent(player({ role: "mod" }))).toMatchObject({
			role: "mod",
			servers: ["*"],
		});
	});
});

describe("actions on a player's staff page (#1702)", () => {
	test("a moderator never sees Titan+, balance, role or season", () => {
		expect(playerActions(player(), as("mod"))).toEqual(["ban"]);
		expect(playerActions(player({ plusUntil: until(5) }), as("mod"))).toEqual([
			"ban",
		]);
	});

	test("an admin gives Titan+, and extends or ends a running one", () => {
		expect(playerActions(player(), as("admin"))).toEqual([
			"grant-plus",
			"balance",
			"season",
			"sign-out",
			"ban",
		]);
		expect(
			playerActions(player({ plusUntil: until(-5) }), as("admin"))
		).not.toContain("end-plus");
		const running = playerActions(player({ plusUntil: until(5) }), as("admin"));
		expect(running).toContain("grant-plus");
		expect(running).toContain("end-plus");
	});

	test("Titan+ for life can only be ended", () => {
		const actions = playerActions(
			player({ plusLifetime: true, plusUntil: until(9999) }),
			as("root")
		);
		expect(actions).not.toContain("grant-plus");
		expect(actions).toContain("end-plus");
	});

	test("staff have Titan+ with their role: nothing to give or end", () => {
		const actions = playerActions(player({ role: "mod" }), as("root"));
		expect(actions).not.toContain("grant-plus");
		expect(actions).not.toContain("end-plus");
	});

	test("nobody bans, signs out or promotes themselves or a higher role", () => {
		expect(playerActions(player(), as("root", "player"))).toEqual([
			"grant-plus",
			"balance",
			"season",
		]);
		expect(playerActions(player({ role: "admin" }), as("mod"))).toEqual([]);
	});

	test("a banned player can be unbanned; a game ban can also be widened", () => {
		expect(playerActions(player({ banned: true }), as("mod"))).toEqual([
			"unban",
		]);
		const serverBan = { expiresAt: null, reason: "", servers: ["tf2-1"] };
		expect(playerActions(player({ serverBan }), as("mod"))).toEqual([
			"unban",
			"ban",
		]);
	});

	test("a timed ban, such as one given in game, can be made longer (#4394)", () => {
		const timed = player({ banExpires: until(7), banned: true });
		expect(playerActions(timed, as("mod"))).toEqual(["unban", "ban"]);
		expect(playerActions(timed, as("root"))).not.toContain("move");
		const staff = player({ banExpires: until(7), banned: true, role: "admin" });
		expect(playerActions(staff, as("mod"))).toEqual([]);
	});

	test("only an owner moves a player to another Steam account (#246)", () => {
		expect(playerActions(player(), as("root")).at(-1)).toBe("move");
		expect(playerActions(player(), as("admin"))).not.toContain("move");
		expect(playerActions(player(), as("root", "player"))).not.toContain("move");
	});

	test("staff and banned players cannot be moved", () => {
		const serverBan = { expiresAt: null, reason: "", servers: ["tf2-1"] };
		for (const stays of [
			player({ role: "mod" }),
			player({ banned: true }),
			player({ serverBan }),
		]) {
			expect(playerActions(stays, as("root"))).not.toContain("move");
		}
	});

	test("nothing is left to do on the account a move locked", () => {
		const accountMove = { locked: true } as AdminUserDetail["accountMove"];
		const locked = player({ accountMove, banned: true });
		expect(playerActions(locked, as("root"))).toEqual([]);
	});
});
