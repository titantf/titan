// HTTP-level checks of the staff players list (new filters, sorts, Titan Plus
// fields, chip counts), the Titan Plus state on the player page, and the
// team list.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { AdminUserDetail, AdminUserPage } from "@hype/contracts/admin";
import type { TeamList } from "@hype/contracts/staff-people";

import {
	type Cast,
	call,
	db,
	inDays,
	makeModerator,
	makeUser,
	setPlus,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-people-harness";

const USERS = "/api/admin/users";
const STAFF = "/api/admin/staff";
const { DonationModel, PLUS_LIFETIME, ProfileModel, UserModel } = db;

let cast: Cast;
/** Paid Titan Plus until day 20. Named to sort between the two below. */
let paid: TestUser;
/** Titan Plus ended 5 days ago. */
let lapsed: TestUser;
/** A plain player. */
let plain: TestUser;
/** Permanent moderator made through the team route: Titan Plus is the perk. */
let perk: TestUser;
/** Moderator until day 30, made through the team route. */
let timed: TestUser;
let banned: TestUser;

async function users(query = ""): Promise<AdminUserPage> {
	const res = await call("GET", `${USERS}${query}`, { user: cast.mod });
	expect(res.status).toBe(200);
	return (await res.json()) as AdminUserPage;
}

const sorted = (ids: string[]) => [...ids].sort();

const setJoined = (user: TestUser, joinedAt: Date) =>
	ProfileModel.updateOne({ userId: user.id }, { $set: { joinedAt } });

beforeAll(async () => {
	cast = await setUpCast();
	plain = await makeUser("user", "zz-gamma");
	paid = await makeUser("user", "ZZ-beta");
	await setPlus(paid, inDays(20));
	await DonationModel.create({
		amountCents: 500,
		currency: "USD",
		months: 1,
		steamId: paid.steamId,
		userId: paid.id,
	});
	lapsed = await makeUser("user", "zz-alpha");
	await setPlus(lapsed, inDays(-5));

	perk = await makeUser("user", "Perk Mod");
	expect((await makeModerator(cast.root, perk)).status).toBe(200);
	timed = await makeUser("user", "Timed Mod");
	expect((await makeModerator(cast.root, timed, inDays(30))).status).toBe(200);

	banned = await makeUser("user", "Banned Player");
	await UserModel.updateOne({ _id: banned.id }, { $set: { banned: true } });

	// Join dates: `plain` is the newest, then `paid`; `lapsed` is the oldest.
	await setJoined(plain, inDays(400));
	await setJoined(paid, inDays(300));
	await setJoined(lapsed, inDays(-900));
}, 120_000);

afterAll(tearDown);

describe("GET /api/admin/users", () => {
	test("role matrix: signed out 401, player 403, mod and up 200", async () => {
		expect((await call("GET", USERS)).status).toBe(401);
		expect((await call("GET", USERS, { user: cast.member })).status).toBe(403);
		expect((await call("GET", USERS, { user: cast.mod })).status).toBe(200);
		expect((await call("GET", USERS, { user: cast.admin })).status).toBe(200);
		expect((await call("GET", USERS, { user: cast.root })).status).toBe(200);
	});

	test("rows carry the Titan Plus state", async () => {
		const page = await users("?limit=50");
		const row = (u: TestUser) => page.items.find((i) => i.id === u.id);

		expect(row(paid)).toMatchObject({
			plusLifetime: false,
			plusStaffPerk: false,
			role: "user",
		});
		expect(new Date(row(paid)?.plusUntil ?? 0).getTime()).toBeGreaterThan(
			Date.now()
		);
		// Ended Titan Plus keeps its (past) end date.
		const lapsedUntil = new Date(row(lapsed)?.plusUntil ?? 0).getTime();
		expect(lapsedUntil).toBeGreaterThan(0);
		expect(lapsedUntil).toBeLessThan(Date.now());
		expect(row(plain)).toMatchObject({
			plusLifetime: false,
			plusStaffPerk: false,
			plusUntil: null,
		});
		expect(row(perk)).toMatchObject({
			plusLifetime: true,
			plusStaffPerk: true,
			role: "mod",
		});
		expect(row(timed)).toMatchObject({
			plusLifetime: false,
			plusStaffPerk: true,
		});
		expect(row(plain)?.joinedAt).not.toBeNull();
		// The totals come only when asked for.
		expect(page.counts).toBeUndefined();
	});

	test("plus=1: active Titan Plus without the staff perk", async () => {
		const page = await users("?plus=1");
		expect(page.items.map((i) => i.id)).toEqual([paid.id]);
		expect(page.total).toBe(1);
		expect(page.items[0]).toMatchObject({ plusStaffPerk: false });
	});

	test("staff=1: every staff role, nobody else", async () => {
		const page = await users("?staff=1&limit=50");
		expect(sorted(page.items.map((i) => i.id))).toEqual(
			sorted([cast.mod.id, cast.admin.id, cast.root.id, perk.id, timed.id])
		);
		expect(page.total).toBe(5);
		// The role select of the Staff filter: one staff role.
		const admins = await users("?staff=1&role=admin");
		expect(admins.items.map((i) => i.id)).toEqual([cast.admin.id]);
		const mods = await users("?staff=1&role=mod&limit=50");
		expect(sorted(mods.items.map((i) => i.id))).toEqual(
			sorted([cast.mod.id, perk.id, timed.id])
		);
	});

	test("links shared before still filter: role and banned", async () => {
		const mods = await users("?role=mod&limit=50");
		expect(sorted(mods.items.map((i) => i.id))).toEqual(
			sorted([cast.mod.id, perk.id, timed.id])
		);
		const bans = await users("?banned=1");
		expect(bans.items.map((i) => i.id)).toEqual([banned.id]);
		const free = await users("?banned=0&limit=50");
		expect(free.items.map((i) => i.id)).not.toContain(banned.id);
		expect(free.total).toBe(9);
	});

	test("sort=joined: newest first; sort=oldest: the reverse", async () => {
		const newest = (await users("?sort=joined&limit=50")).items.map(
			(i) => i.id
		);
		expect(newest.slice(0, 2)).toEqual([plain.id, paid.id]);
		expect(newest.at(-1)).toBe(lapsed.id);

		const oldest = (await users("?sort=oldest&limit=50")).items.map(
			(i) => i.id
		);
		expect(oldest).toEqual([...newest].reverse());
		// Pages follow the order.
		const page2 = await users("?sort=oldest&limit=3&page=4");
		expect(page2.items.map((i) => i.id)).toEqual([plain.id]);
	});

	test("sort=name: A to Z without regard to case", async () => {
		const names = (await users("?sort=name&limit=50")).items.map((i) => i.name);
		expect(names.filter((n) => n.toLowerCase().startsWith("zz-"))).toEqual([
			"zz-alpha",
			"ZZ-beta",
			"zz-gamma",
		]);
		expect(names.indexOf("Banned Player")).toBeLessThan(
			names.indexOf("Perk Mod")
		);
		// With a search the same three still come back.
		const found = await users("?sort=name&q=zz-");
		expect(sorted(found.items.map((i) => i.id))).toEqual(
			sorted([lapsed.id, paid.id, plain.id])
		);
	});

	test("counts=1 returns the chip totals", async () => {
		const page = await users("?counts=1&limit=1");
		expect(page.counts).toEqual({ all: 10, banned: 1, plus: 1, staff: 5 });
		expect(page.items).toHaveLength(1);
		expect(page.total).toBe(10);
	});

	test("validation", async () => {
		for (const query of ["?sort=score", "?plus=yes", "?staff=2"]) {
			// biome-ignore lint/performance/noAwaitInLoops: three sequential requests
			const res = await call("GET", `${USERS}${query}`, { user: cast.mod });
			expect(res.status).toBe(400);
		}
	});
});

describe("GET /api/admin/users/:id", () => {
	test("the player page tells a subscriber from a staff perk", async () => {
		const profileOf = async (u: TestUser) =>
			(
				(await (
					await call("GET", `${USERS}/${u.id}`, { user: cast.mod })
				).json()) as AdminUserDetail
			).profile;
		expect(await profileOf(paid)).toMatchObject({
			plusLifetime: false,
			plusStaffPerk: false,
		});
		expect(await profileOf(perk)).toMatchObject({
			plusLifetime: true,
			plusStaffPerk: true,
		});
		expect(await profileOf(plain)).toMatchObject({
			plusLifetime: false,
			plusStaffPerk: false,
			plusUntil: null,
		});
	});
});

describe("GET /api/admin/staff", () => {
	const list = async (user: TestUser) => {
		const res = await call("GET", STAFF, { user });
		expect(res.status).toBe(200);
		return ((await res.json()) as TeamList).items;
	};

	test("staff only", async () => {
		expect((await call("GET", STAFF)).status).toBe(401);
		expect((await call("GET", STAFF, { user: plain })).status).toBe(403);
	});

	test("owners get every staff member once, with flags, nickname and end date", async () => {
		const items = await list(cast.root);
		expect(items).toHaveLength(5);
		expect(new Set(items.map((i) => i.id)).size).toBe(5);
		const row = (u: TestUser) => items.find((i) => i.id === u.id);
		expect(row(perk)).toMatchObject({
			grant: {
				expiresAt: null,
				flags: "acfjkot:80",
				nickname: "Perk Mod nick",
			},
			name: "Perk Mod",
			role: "mod",
			steamId: perk.steamId,
		});
		const ends = new Date(row(timed)?.grant?.expiresAt ?? 0).getTime();
		expect(Math.abs(ends - inDays(30).getTime())).toBeLessThan(60_000);
		// A role set without a grant has no flags and never ends.
		expect(row(cast.root)).toMatchObject({
			grant: { expiresAt: null, flags: "" },
			role: "root",
		});
	});

	test("other staff get the same people with levels, without the role settings", async () => {
		const items = await list(cast.mod);
		expect(sorted(items.map((i) => i.id))).toEqual(
			sorted((await list(cast.root)).map((i) => i.id))
		);
		expect(items.every((i) => i.grant === undefined)).toBe(true);
		expect(items.find((i) => i.id === cast.admin.id)).toMatchObject({
			level: 1,
			role: "admin",
			today: { xp: 0 },
			xp: 0,
		});
	});

	test("a name without its colour tag, and the avatar they chose", async () => {
		const avatar = "https://titan.tf/chosen.png";
		await ProfileModel.updateOne(
			{ userId: perk.id },
			{
				$set: {
					avatar,
					avatarChoice: { kind: "class" },
					name: "<#ef8141>Perk Mod",
					steamAvatar: "https://avatars.steamstatic.com/abc_full.jpg",
				},
			}
		);
		const row = (await list(cast.mod)).find((i) => i.id === perk.id);
		expect(row).toMatchObject({ image: avatar, name: "Perk Mod" });
	});

	test("a permanent role gives the lifetime date to plusUntil (the staff perk)", async () => {
		const profile = await ProfileModel.findOne({ userId: perk.id }).lean();
		expect(profile?.plusUntil?.getTime()).toBe(PLUS_LIFETIME.getTime());
	});
});

describe("join dates of imported players", () => {
	test("no join date shows as none, not 1 Jan 1970", async () => {
		const imported = await makeUser("user", "Imported Player");
		// As the import leaves a player whose legacy `joined` was 0: no profile
		// join date and the epoch as the account's sign-up date.
		await ProfileModel.updateOne(
			{ userId: imported.id },
			{ $unset: { joinedAt: 1 } }
		);
		await UserModel.updateOne(
			{ _id: imported.id },
			{ $set: { createdAt: new Date(0) } }
		);

		const page = await users(`?q=${imported.steamId}`);
		expect(page.items.map((i) => i.id)).toEqual([imported.id]);
		expect(page.items[0]).toMatchObject({ createdAt: null, joinedAt: null });

		const res = await call("GET", `${USERS}/${imported.id}`, {
			user: cast.mod,
		});
		const detail = (await res.json()) as AdminUserDetail;
		expect(detail.profile?.joinedAt).toBeNull();
		expect(detail.user.createdAt).toBeNull();
	});
});
