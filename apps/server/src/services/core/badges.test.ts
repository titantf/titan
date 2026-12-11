// One table pins the Titan+ flag and the badge every surface shows for the
// same accounts (rule table: services/core/badges.ts). A change to a
// surface's legacy rule must change this table on purpose.
import { describe, expect, test } from "bun:test";

import { badgeFor as chatBadge, emoteLimitFor } from "../chat/format";
import { badgeFor as forumBadge } from "../forum/authors";
import { toAuthorSummary } from "../social/authors";
import { hasPlus, isPlusActive, MASTER_STEAM_ID, userBadge } from "./badges";
import { isPlus as accountPlus } from "./settings";
import { userBadge as cardBadge } from "./user-cards";

// toAuthorSummary reads the clock: keep NOW real and FUTURE/PAST a day away.
const NOW = new Date();
const FUTURE = new Date(NOW.getTime() + 86_400_000);
const PAST = new Date(NOW.getTime() - 86_400_000);

interface Account {
	plusUntil: Date | null;
	role: string;
	steamId: string;
}

const ACCOUNTS: Record<string, Account> = {
	expiredPlus: { plusUntil: PAST, role: "user", steamId: "76561198000000002" },
	master: { plusUntil: null, role: "root", steamId: MASTER_STEAM_ID },
	mod: { plusUntil: null, role: "mod", steamId: "76561198000000001" },
	plainUser: { plusUntil: null, role: "user", steamId: "76561198000000004" },
	plus: { plusUntil: FUTURE, role: "user", steamId: "76561198000000003" },
};

type Surface = (a: Account) => unknown;

const SURFACES: Record<string, Surface> = {
	/** /api/core/me, settings Plus status, home. */
	account: (a) => accountPlus({ plusUntil: a.plusUntil }, a.role, NOW),
	authorCardBadge: (a) => cardBadge(a.role, a.plusUntil, NOW),
	chatBadge: (a) => chatBadge({ ...a, now: NOW }),
	chatEmoteLimit: (a) => emoteLimitFor({ ...a, now: NOW }),
	/** commerce plusStatus().active, game API sections. */
	commerceAndGame: (a) => isPlusActive(a.plusUntil, NOW),
	forumBadge: (a) => forumBadge(a.role, a.plusUntil, NOW.getTime()),
	liveServers: (a) =>
		hasPlus(a.plusUntil, a.role, { now: NOW, staffImpliesPlus: true }),
	socialPlus: (a) => {
		const summary = toAuthorSummary(
			{ plusUntil: a.plusUntil, steamId: a.steamId, userId: {} as never },
			a.role
		);
		return [summary.plus, summary.badge?.kind ?? null];
	},
};

const EXPECTED: Record<string, Record<string, unknown>> = {
	account: {
		expiredPlus: false,
		master: true,
		mod: true,
		plainUser: false,
		plus: true,
	},
	authorCardBadge: {
		expiredPlus: null,
		master: "root",
		mod: "mod",
		plainUser: null,
		plus: "plus",
	},
	chatBadge: {
		expiredPlus: null,
		master: null,
		mod: "mod",
		plainUser: null,
		plus: "plus",
	},
	chatEmoteLimit: {
		expiredPlus: 5,
		master: 100,
		mod: 100,
		plainUser: 5,
		plus: 100,
	},
	commerceAndGame: {
		expiredPlus: false,
		master: false,
		mod: false,
		plainUser: false,
		plus: true,
	},
	forumBadge: {
		expiredPlus: null,
		master: "root",
		mod: "mod",
		plainUser: null,
		plus: "plus",
	},
	liveServers: {
		expiredPlus: false,
		master: true,
		mod: true,
		plainUser: false,
		plus: true,
	},
	socialPlus: {
		expiredPlus: [false, null],
		master: [false, "root"],
		mod: [false, "mod"],
		plainUser: [false, null],
		plus: [true, "plus"],
	},
};

describe("Titan+ and badge rules per surface", () => {
	for (const [surface, fn] of Object.entries(SURFACES)) {
		test(surface, () => {
			const actual = Object.fromEntries(
				Object.entries(ACCOUNTS).map(([name, account]) => [name, fn(account)])
			);
			expect(actual).toEqual(EXPECTED[surface] as Record<string, unknown>);
		});
	}

	test("one implementation: user-cards re-exports the core rule", () => {
		expect(cardBadge).toBe(userBadge);
	});

	test("a precomputed plus flag and multi-role strings", () => {
		expect(userBadge("user,admin", false)).toBe("admin");
		expect(userBadge("user", true)).toBe("plus");
		expect(userBadge(null, false)).toBeNull();
		expect(
			userBadge("root", null, { hideMaster: true, steamId: MASTER_STEAM_ID })
		).toBeNull();
		expect(userBadge("root", null, { steamId: MASTER_STEAM_ID })).toBe("root");
	});
});
