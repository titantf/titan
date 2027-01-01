// bun test apps/server/src/services/admin
// Admin services, part 2: staff roles (RoleGrant is the only store), user
// search, the session redaction in user detail, the contracts agreeing with
// the models, and Discord embeds. Shared setup in admin.fixtures.ts.
import { describe, expect, spyOn, test } from "bun:test";
import {
	ADMIN_CURRENCY_VALUES,
	SERVER_LOG_STATUS_VALUES,
	SITE_ALERT_COLOR_VALUES,
	SITE_ALERT_KEY_VALUES,
	SITE_ALERT_VIDEO_VALUES,
	SITE_PROMO_KEY_VALUES,
	STAFF_ROLE_VALUES,
} from "@hype/contracts/admin";
import {
	AccountModel,
	DeviceSessionModel,
	DonationModel,
	mongoose,
	PLUS_LIFETIME,
	ProfileModel,
	RoleGrantModel,
	SERVER_LOG_STATUSES,
	SessionModel,
	SITE_ALERT_COLORS,
	SITE_ALERT_KEYS,
	SITE_ALERT_VIDEO_TYPES,
	SITE_PROMO_KEYS,
	STAFF_ROLES,
	UserModel,
} from "@hype/db";
import { CURRENCY_FIELDS } from "@hype/db/lib/wallet";
import { syncRoleGrant } from "../core/roles";
import { makeUser, setupAdminDatabase } from "./admin.fixtures";
import { buildEmbed } from "./discord";
import {
	assertRoleSeen,
	flagsForRole,
	removeStaff,
	type SeenRole,
	upsertStaff,
} from "./staff";
import { listTeam } from "./team";
import { canSeeSessionDetails, getUserDetail, searchUsers } from "./users";

setupAdminDatabase();

describe("staff roles (RoleGrant is the only store)", () => {
	test("flags are adjusted to derive the chosen role", () => {
		expect(flagsForRole("abcfjkot:80", "mod")).toEqual({
			flags: "acfjkot",
			immunity: 80,
		});
		expect(flagsForRole("abcfjkot:80", "admin").flags).toBe("abcfjkot");
		expect(flagsForRole("rt", "root").flags).toBe("rtz");
		expect(flagsForRole("z", "admin").flags).toBe("b");
	});

	test("upsert writes the grant and derives user.role; core expiry demotes", async () => {
		const u = await makeUser();
		const staff = await upsertStaff(u.id, u.steamId, {
			expiresAt: new Date(Date.now() + 60_000),
			flags: "abcfjkot:80",
			nickname: "Modder",
			role: "mod",
		});
		expect(staff.role).toBe("mod");
		expect((await UserModel.findById(u.id).lean())?.role).toBe("mod");
		const grant = await RoleGrantModel.findOne({ steamId: u.steamId }).lean();
		expect(grant?.flags).toBe("acfjkot");
		expect(grant?.immunity).toBe(80);
		expect(grant?.nickname).toBe("Modder");

		// Editing (e.g. making permanent) keeps one grant row.
		await upsertStaff(u.id, u.steamId, {
			expiresAt: null,
			flags: "o",
			nickname: "Modder",
			role: "admin",
		});
		expect(await RoleGrantModel.countDocuments({ steamId: u.steamId })).toBe(1);
		const permanent = await RoleGrantModel.findOne({
			steamId: u.steamId,
		}).lean();
		expect(permanent?.expiresAt ?? null).toBeNull();
		expect((await UserModel.findById(u.id).lean())?.role).toBe("admin");

		// Expire it: the core sync (core-expire-role-grants) demotes.
		await RoleGrantModel.updateOne(
			{ steamId: u.steamId },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		expect((await syncRoleGrant(u.steamId)).role).toBe("user");
		expect((await UserModel.findById(u.id).lean())?.role).toBe("user");
	});

	test("an edit that started from an older role is refused", async () => {
		const u = await makeUser();
		const role = { flags: "o:20", nickname: "Modder", role: "mod" } as const;
		await upsertStaff(u.id, u.steamId, { ...role, expiresAt: null });
		const opened: SeenRole = { expiresAt: null, flags: "o:20", servers: ["*"] };
		await assertRoleSeen(u.steamId, opened);

		// Another owner ends the role while the form is open.
		const expiresAt = new Date(Date.now() + 60_000);
		await upsertStaff(u.id, u.steamId, { ...role, expiresAt });
		await expect(assertRoleSeen(u.steamId, opened)).rejects.toMatchObject({
			code: "CHANGED_MEANWHILE",
			status: 409,
		});
		await assertRoleSeen(u.steamId, { ...opened, expiresAt });

		// A site role without a grant.
		const other = await makeUser();
		await assertRoleSeen(other.steamId, { ...opened, flags: "" });
	});

	test("the start on the team is kept by an edit and reset by a break", async () => {
		const u = await makeUser();
		const save = (role: "admin" | "mod") =>
			upsertStaff(u.id, u.steamId, {
				expiresAt: null,
				flags: "o",
				nickname: "",
				role,
			});
		const since = async () =>
			(await RoleGrantModel.findOne({ steamId: u.steamId }).lean())?.staffSince;
		const backdate = (set: object) =>
			RoleGrantModel.updateOne({ steamId: u.steamId }, { $set: set });
		// A Titan+ grant from before is the same row, not time on the team.
		await RoleGrantModel.create({ flags: "r", steamId: u.steamId });
		await save("mod");
		expect(Date.now() - ((await since())?.getTime() ?? 0)).toBeLessThan(60_000);

		const old = new Date("2026-01-05T00:00:00Z");
		await backdate({ staffSince: old });
		await save("admin");
		expect(await since()).toEqual(old);

		// The role ran out: a new one starts today.
		await backdate({ expiresAt: new Date(Date.now() - 1000) });
		await save("mod");
		expect((await since())?.getTime()).toBeGreaterThan(old.getTime());

		await removeStaff(u.id, u.steamId);
		expect(await since()).toBeUndefined();
	});

	test("listTeam and the detail page read the grant", async () => {
		const u = await makeUser();
		await upsertStaff(u.id, u.steamId, {
			expiresAt: null,
			flags: "bz:50",
			nickname: "Boss",
			role: "admin",
		});
		// Their Titan 3D avatar, not the Steam picture behind it (#2581).
		await ProfileModel.updateOne(
			{ userId: u.id },
			{ $set: { avatar: "/chosen.webp", steamAvatar: "/steam.jpg" } }
		);
		const row = (await listTeam({ manage: true })).find(
			(s) => s.id === String(u.id)
		);
		expect(row).toMatchObject({
			grant: { flags: "b:50", nickname: "Boss" },
			image: "/chosen.webp",
			role: "admin",
		});
		const detail = await getUserDetail(u.id, { id: "x", role: "root" });
		expect(detail?.staff).toMatchObject({ flags: "b:50", role: "admin" });
	});

	test("remove drops staff flags, keeps Titan+ 'r', demotes", async () => {
		const plus = await makeUser("mod");
		await RoleGrantModel.create({ flags: "orx", steamId: plus.steamId });
		await removeStaff(plus.id, plus.steamId);
		expect(
			(await RoleGrantModel.findOne({ steamId: plus.steamId }).lean())?.flags
		).toBe("r");
		expect((await UserModel.findById(plus.id).lean())?.role).toBe("user");

		const plain = await makeUser("admin");
		await RoleGrantModel.create({ flags: "abk", steamId: plain.steamId });
		await removeStaff(plain.id, plain.steamId);
		expect(await RoleGrantModel.exists({ steamId: plain.steamId })).toBeNull();
		expect((await UserModel.findById(plain.id).lean())?.role).toBe("user");
	});

	test("the Titan+ of a role ends with it, unless they had their own", async () => {
		const plusUntil = async (userId: mongoose.Types.ObjectId) =>
			(await ProfileModel.findOne({ userId }).lean())?.plusUntil?.getTime();
		const promote = (u: { id: mongoose.Types.ObjectId; steamId: string }) =>
			upsertStaff(u.id, u.steamId, {
				expiresAt: null,
				flags: "o",
				nickname: "",
				role: "mod",
			});
		const mod = await makeUser();
		await promote(mod);
		expect(await plusUntil(mod.id)).toBe(PLUS_LIFETIME.getTime());
		await removeStaff(mod.id, mod.steamId);
		expect(await plusUntil(mod.id)).toBeLessThanOrEqual(Date.now());

		// They paid for Titan+ too: what is left of it is not known, so it stays.
		const payer = await makeUser();
		await DonationModel.create({
			months: 1,
			steamId: payer.steamId,
			userId: payer.id,
		});
		await promote(payer);
		await removeStaff(payer.id, payer.steamId);
		expect(await plusUntil(payer.id)).toBe(PLUS_LIFETIME.getTime());

		// An old-site Titan+ grant that became a staff role is their own as well.
		const imported = await makeUser();
		await RoleGrantModel.create({
			flags: "rt",
			legacyId: 990_001,
			steamId: imported.steamId,
			userId: imported.id,
		});
		await promote(imported);
		await removeStaff(imported.id, imported.steamId);
		expect(await plusUntil(imported.id)).toBe(PLUS_LIFETIME.getTime());
	});

	test("users without a SteamID cannot be made staff", async () => {
		await expect(
			upsertStaff(new mongoose.Types.ObjectId(), undefined, {
				expiresAt: null,
				flags: "",
				nickname: "",
				role: "mod",
			})
		).rejects.toMatchObject({ code: "NO_STEAM_ID" });
	});
});

describe("user search", () => {
	test("search escapes regex and matches steam ids in any format", async () => {
		const u = await makeUser();
		const byName = await searchUsers({ limit: 10, page: 1, q: u.name });
		expect(byName.items.some((i) => i.id === String(u.id))).toBe(true);
		const accountId = BigInt(u.steamId) - 76_561_197_960_265_728n;
		const bySteam3 = await searchUsers({
			limit: 10,
			page: 1,
			q: `[U:1:${accountId}]`,
		});
		expect(bySteam3.items.map((i) => i.id)).toEqual([String(u.id)]);
		const evil = await searchUsers({ limit: 10, page: 1, q: ".*" });
		expect(evil.total).toBe(0);
	});

	test("role / ban filters page and count exactly (aggregation)", async () => {
		const banned = await Promise.all(
			Array.from({ length: 5 }, () => makeUser("user"))
		);
		await UserModel.updateMany(
			{ _id: { $in: banned.map((b) => b.id) } },
			{ $set: { banned: true } }
		);
		const page1 = await searchUsers({ banned: true, limit: 2, page: 1 });
		const page3 = await searchUsers({ banned: true, limit: 2, page: 3 });
		expect(page1.total).toBe(5);
		expect(page1.items).toHaveLength(2);
		expect(page3.items).toHaveLength(1);
		expect(page1.items.every((i) => i.banned)).toBe(true);

		const named = await searchUsers({
			banned: true,
			limit: 10,
			page: 1,
			q: banned[0]?.steamId,
		});
		expect(named.items.map((i) => i.id)).toEqual([String(banned[0]?.id)]);

		const notBanned = await searchUsers({ banned: false, limit: 100, page: 1 });
		expect(notBanned.items.some((i) => i.banned)).toBe(false);
		const total = await ProfileModel.countDocuments();
		expect(notBanned.total).toBe(total - 5);

		// Nobody filtered out: the total is everybody, on every page.
		// It comes from the collection's own count, never from counting them all.
		const counted = spyOn(ProfileModel, "countDocuments");
		const everyone = await searchUsers({ limit: 2, page: 2 });
		expect(counted).not.toHaveBeenCalled();
		counted.mockRestore();
		expect(everyone.total).toBe(total);
		expect(everyone.items).toHaveLength(2);

		// Legacy users without a role field still match role=user.
		const legacy = await makeUser();
		await UserModel.collection.updateOne(
			{ _id: legacy.id },
			{ $unset: { role: "" } }
		);
		const users = await searchUsers({
			limit: 5,
			page: 1,
			q: legacy.steamId,
			role: "user",
		});
		expect(users.total).toBe(1);
	});
});

describe("user detail session redaction", () => {
	test("canSeeSessionDetails: admin+ on lower roles, root on all, self", () => {
		const t = (role: string) => ({ id: "t", role });
		expect(canSeeSessionDetails({ id: "m", role: "mod" }, t("user"))).toBe(
			false
		);
		expect(canSeeSessionDetails({ id: "a", role: "admin" }, t("user"))).toBe(
			true
		);
		expect(canSeeSessionDetails({ id: "a", role: "admin" }, t("mod"))).toBe(
			true
		);
		expect(canSeeSessionDetails({ id: "a", role: "admin" }, t("admin"))).toBe(
			false
		);
		expect(canSeeSessionDetails({ id: "a", role: "admin" }, t("root"))).toBe(
			false
		);
		expect(canSeeSessionDetails({ id: "r", role: "root" }, t("root"))).toBe(
			true
		);
		expect(canSeeSessionDetails({ id: "t", role: "mod" }, t("mod"))).toBe(true);
	});

	test("mods get date + country only", async () => {
		const target = await makeUser("admin");
		const [session] = await SessionModel.create([
			{
				expiresAt: new Date(Date.now() + 86_400_000),
				ipAddress: "203.0.113.9",
				token: `tok-${target.steamId}`,
				userAgent: "Mozilla/5.0",
				userId: target.id,
			},
		]);
		await DeviceSessionModel.create({ country: "NL", sessionId: session?._id });
		const asMod = await getUserDetail(target.id, { id: "m", role: "mod" });
		expect(asMod?.sessionDetails).toBe(false);
		expect(asMod?.sessions).toHaveLength(1);
		expect(asMod?.sessions[0]).toMatchObject({ country: "NL" });
		expect(asMod?.sessions[0]).not.toHaveProperty("ipAddress");
		expect(asMod?.sessions[0]).not.toHaveProperty("userAgent");
		expect(JSON.stringify(asMod)).not.toContain("203.0.113.9");

		const asAdmin = await getUserDetail(target.id, { id: "a", role: "admin" });
		expect(asAdmin?.sessions[0]).not.toHaveProperty("ipAddress");
		const asRoot = await getUserDetail(target.id, { id: "r", role: "root" });
		expect(asRoot?.sessionDetails).toBe(true);
		expect(asRoot?.sessions[0]?.ipAddress).toBe("203.0.113.9");
	});

	test("linked accounts: mods see that one is linked, not whose it is", async () => {
		const target = await makeUser("user");
		await AccountModel.create([
			{
				accountId: `dc-${target.steamId}`,
				accessToken: "secret-token",
				providerId: "discord",
				userId: target.id,
				username: "medic.main",
			},
		]);
		const asMod = await getUserDetail(target.id, { id: "m", role: "mod" });
		expect(asMod?.accounts).toHaveLength(1);
		expect(asMod?.accounts[0]).toMatchObject({
			accountId: null,
			provider: "discord",
			username: null,
		});
		const asAdmin = await getUserDetail(target.id, { id: "a", role: "admin" });
		expect(asAdmin?.accounts[0]).toMatchObject({
			accountId: `dc-${target.steamId}`,
			username: "medic.main",
		});
		expect(JSON.stringify(asAdmin)).not.toContain("secret-token");
	});
});

describe("contracts agree with the models", () => {
	test("enums match", () => {
		expect([...STAFF_ROLE_VALUES]).toEqual([...STAFF_ROLES]);
		expect([...SITE_ALERT_KEY_VALUES]).toEqual([...SITE_ALERT_KEYS]);
		expect([...SITE_ALERT_COLOR_VALUES]).toEqual([...SITE_ALERT_COLORS]);
		expect([...SITE_ALERT_VIDEO_VALUES]).toEqual([...SITE_ALERT_VIDEO_TYPES]);
		expect([...SITE_PROMO_KEY_VALUES]).toEqual([...SITE_PROMO_KEYS]);
		expect([...SERVER_LOG_STATUS_VALUES]).toEqual([...SERVER_LOG_STATUSES]);
		// Daily tokens stay stored but are retired from staff pickers (#1000).
		expect(CURRENCY_FIELDS.filter((c) => c !== "tokens")).toEqual([
			...ADMIN_CURRENCY_VALUES,
		]);
	});
});

describe("discord", () => {
	test("embed mirrors legacy shape", () => {
		expect(buildEmbed({ color: "#4bdeff", message: "m", title: "t" })).toEqual({
			color: 0x4b_de_ff,
			description: "m",
			title: "t",
		});
	});
});
