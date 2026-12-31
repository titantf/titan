// HTTP tests for /api/guilds, part 2: ranks, kick, leave, transfer,
// settings, disband, the guild page and leaderboard, and the staff rename /
// disband routes (part 1 is guilds.test.ts).
import { describe, expect, test } from "bun:test";

import {
	app,
	call,
	clearCache,
	createGuild,
	crew,
	db,
	errorCode,
	makeUser,
	rankOf,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const {
	BanModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	NotificationModel,
	ServerLogModel,
	ServerPlaytimeModel,
} = db;

registerGuildTestDb();

describe("ranks, kick, leave, transfer", () => {
	test("only the owner promotes and demotes; the owner's rank is not editable", async () => {
		const { guild, member, officer, owner } = await crew();
		const byOfficer = await call(
			"PUT",
			`/${guild.tag}/members/${member.id}/rank`,
			officer,
			{ body: { rank: "officer" } }
		);
		expect(await errorCode(byOfficer)).toBe("GUILD_RANK_TOO_LOW");
		const ownerRank = await call(
			"PUT",
			`/${guild.tag}/members/${owner.id}/rank`,
			owner,
			{ body: { rank: "member" } }
		);
		expect(await errorCode(ownerRank)).toBe("CANNOT_CHANGE_OWNER_RANK");
		const demote = await call(
			"PUT",
			`/${guild.tag}/members/${officer.id}/rank`,
			owner,
			{ body: { rank: "member" } }
		);
		expect(demote.status).toBe(200);
		expect(await rankOf(officer)).toBe("member");
	});

	test("kick: officer removes members only; owner removes officers; nobody removes the owner", async () => {
		const { guild, member, officer, owner } = await crew();
		const other = await makeUser();
		await call("POST", `/${guild.tag}/join`, other);
		await call("PUT", `/${guild.tag}/members/${other.id}/rank`, owner, {
			body: { rank: "officer" },
		});

		const officerOnOfficer = await call(
			"DELETE",
			`/${guild.tag}/members/${other.id}`,
			officer
		);
		expect(await errorCode(officerOnOfficer)).toBe("GUILD_RANK_TOO_LOW");
		const officerOnOwner = await call(
			"DELETE",
			`/${guild.tag}/members/${owner.id}`,
			officer
		);
		expect(await errorCode(officerOnOwner)).toBe("GUILD_RANK_TOO_LOW");
		const memberOnMember = await call(
			"DELETE",
			`/${guild.tag}/members/${officer.id}`,
			member
		);
		expect(memberOnMember.status).toBe(403);
		const self = await call(
			"DELETE",
			`/${guild.tag}/members/${owner.id}`,
			owner
		);
		expect(await errorCode(self)).toBe("CANNOT_KICK_SELF");

		const officerOnMember = await call(
			"DELETE",
			`/${guild.tag}/members/${member.id}`,
			officer
		);
		expect(officerOnMember.status).toBe(200);
		expect(await rankOf(member)).toBeNull();
		expect(
			await NotificationModel.countDocuments({
				recipientId: member.id,
				type: "guild.kicked",
			})
		).toBe(1);
		const ownerOnOfficer = await call(
			"DELETE",
			`/${guild.tag}/members/${other.id}`,
			owner
		);
		expect(ownerOnOfficer.status).toBe(200);
		const doc = await GuildModel.findById(guild.id).lean<{
			memberCount: number;
		}>();
		expect(doc?.memberCount).toBe(2);
	});

	test("members leave; the owner cannot leave until the guild is handed over", async () => {
		const { guild, member, officer, owner } = await crew();
		expect((await call("POST", `/${guild.tag}/leave`, member)).status).toBe(
			200
		);
		const ownerLeave = await call("POST", `/${guild.tag}/leave`, owner);
		expect(await errorCode(ownerLeave)).toBe("OWNER_CANNOT_LEAVE");

		const byOfficer = await call("POST", `/${guild.tag}/transfer`, officer, {
			body: { userId: owner.id },
		});
		expect(await errorCode(byOfficer)).toBe("GUILD_RANK_TOO_LOW");
		const toOutsider = await call("POST", `/${guild.tag}/transfer`, owner, {
			body: { userId: member.id },
		});
		expect(await errorCode(toOutsider)).toBe("MEMBER_NOT_FOUND");
		const transfer = await call("POST", `/${guild.tag}/transfer`, owner, {
			body: { userId: officer.id },
		});
		expect(transfer.status).toBe(200);
		expect(await rankOf(officer)).toBe("owner");
		expect(await rankOf(owner)).toBe("officer");
		const doc = await GuildModel.findById(guild.id).lean<{
			ownerId: unknown;
		}>();
		expect(String(doc?.ownerId)).toBe(officer.id);
		expect((await call("POST", `/${guild.tag}/leave`, owner)).status).toBe(200);
	});

	test("the owner cannot hand the guild to a banned member", async () => {
		const { guild, officer, owner } = await crew();
		await BanModel.create({
			bannedById: owner.id,
			createdAt: new Date(),
			lengthSeconds: 0,
			permanent: true,
			reason: "cheating",
			steamId: officer.steamId,
			userId: officer.id,
		});
		const res = await call("POST", `/${guild.tag}/transfer`, owner, {
			body: { userId: officer.id },
		});
		expect(await errorCode(res)).toBe("MEMBER_BANNED");
		expect(await rankOf(owner)).toBe("owner");
		expect(await rankOf(officer)).toBe("officer");
	});
});

describe("settings and disband", () => {
	test("only the owner edits settings and disbands", async () => {
		const { guild, member, officer, owner } = await crew();
		const edit = await call("PATCH", `/${guild.tag}`, officer, {
			body: { description: "hi" },
		});
		expect(await errorCode(edit)).toBe("GUILD_RANK_TOO_LOW");
		const byOfficer = await call("DELETE", `/${guild.tag}`, officer);
		expect(await errorCode(byOfficer)).toBe("GUILD_RANK_TOO_LOW");
		const byMember = await call("DELETE", `/${guild.tag}`, member);
		expect(await errorCode(byMember)).toBe("GUILD_RANK_TOO_LOW");
		const pendingPlayer = await makeUser();
		await call("POST", `/${guild.tag}/invites`, owner, {
			body: { steamId: pendingPlayer.steamId },
		});
		const res = await call("DELETE", `/${guild.tag}`, owner);
		expect(res.status).toBe(200);
		expect(await GuildModel.exists({ _id: guild.id })).toBeNull();
		expect(await GuildMemberModel.countDocuments({ guildId: guild.id })).toBe(
			0
		);
		expect(await GuildPendingModel.countDocuments({ guildId: guild.id })).toBe(
			0
		);
		// The guild's own page answers 404 from now on.
		expect(
			await NotificationModel.countDocuments({
				"payload.href": "/guilds",
				recipientId: { $in: [officer.id, member.id] },
				type: "guild.disbanded",
			})
		).toBe(2);
	});
});

describe("guild page and leaderboard", () => {
	test("viewer fields; pending lists only for officers and the owner", async () => {
		const { guild, member, officer } = await crew();
		await GuildModel.updateOne(
			{ _id: guild.id },
			{ $set: { joinMode: "request" } }
		);
		const player = await makeUser();
		await call("POST", `/${guild.tag}/join`, player);

		const asOfficer = (await (
			await call("GET", `/${guild.tag.toLowerCase()}`, officer)
		).json()) as {
			members: { rank: string }[];
			pending: { requests: unknown[] } | null;
			viewer: { guildTag: string | null; rank: string | null; userId: string };
		};
		expect(asOfficer.viewer).toMatchObject({
			guildTag: guild.tag,
			rank: "officer",
			userId: officer.id,
		});
		expect(asOfficer.pending?.requests).toHaveLength(1);
		expect(asOfficer.members.map((m) => m.rank)).toEqual([
			"owner",
			"officer",
			"member",
		]);

		const asMember = (await (
			await call("GET", `/${guild.tag}`, member)
		).json()) as { pending: unknown };
		expect(asMember.pending).toBeNull();

		const asPlayer = (await (
			await call("GET", `/${guild.tag}`, player)
		).json()) as { viewer: { canJoin: boolean; pending: string | null } };
		expect(asPlayer.viewer).toMatchObject({
			canJoin: true,
			pending: "request",
		});

		// A member of another guild sees their own tag (the HQ nav links it).
		const other = await createGuild(await makeUser());
		const asOutsider = (await (
			await call("GET", `/${other.tag}`, member)
		).json()) as { viewer: { guildTag: string | null; rank: string | null } };
		expect(asOutsider.viewer).toMatchObject({
			guildTag: guild.tag,
			rank: null,
		});

		const anonymous = await call("GET", `/${guild.tag}`, null);
		expect(anonymous.status).toBe(200);
		expect(
			((await anonymous.json()) as { viewer: { userId: string | null } }).viewer
				.userId
		).toBeNull();
		expect((await call("GET", "/ZZZZZ", null)).status).toBe(404);
	});

	test("the all-time board sums members' XP and play time, highest first", async () => {
		const rich = await makeUser({ score: 900_000 });
		const poor = await makeUser({ score: 10 });
		const richGuild = await createGuild(rich);
		const poorGuild = await createGuild(poor);
		const helper = await makeUser({ score: 100_000 });
		await ServerPlaytimeModel.create({ steamId: helper.steamId, total: 7200 });
		await call("POST", `/${richGuild.tag}/join`, helper);

		const res = await call("GET", "/?limit=100&board=all", null);
		expect(res.headers.get("cache-control")).toContain("public");
		const page = (await res.json()) as {
			items: {
				playtimeHours: number;
				position: number;
				score: number;
				tag: string;
			}[];
		};
		const richRow = page.items.find((f) => f.tag === richGuild.tag);
		const poorRow = page.items.find((f) => f.tag === poorGuild.tag);
		expect(richRow).toMatchObject({ playtimeHours: 2, score: 1_000_000 });
		expect(richRow?.position).toBeLessThan(poorRow?.position ?? 0);

		const search = (await (
			await call("GET", `/?board=all&q=${richGuild.tag.toLowerCase()}`, null)
		).json()) as { items: { position: number | null; tag: string }[] };
		expect(search.items[0]).toMatchObject({
			position: null,
			tag: richGuild.tag,
		});
	});

	test("the search finds a guild by the start of any word in its name", async () => {
		const { tag } = await createGuild(await makeUser(), {
			name: "Qorvex Night Zumbra",
		});
		const found = async (q: string) => {
			const res = await call("GET", `/?q=${encodeURIComponent(q)}`, null);
			const page = (await res.json()) as { items: { tag: string }[] };
			return page.items.map((guild) => guild.tag);
		};
		expect(await found("qorv")).toEqual([tag]);
		expect(await found("NIGHT Zum")).toEqual([tag]);
		expect(await found("zumbra")).toEqual([tag]);
		// Not from the middle of a word, and no pattern characters.
		expect(await found("umbra")).toEqual([]);
		expect(await found("qor.ex")).toEqual([]);
	});

	test("the overall leaderboard shows the tag next to members' names", async () => {
		const owner = await makeUser({ score: 5_000_000 });
		const guild = await createGuild(owner);
		const loner = await makeUser({ score: 4_999_999 });
		clearCache("lb:");
		const res = await app.request("/api/stats/leaderboards/overall?limit=100");
		const { items } = (await res.json()) as {
			items: {
				player: { guild?: { tag: string } | null; steamId: string };
			}[];
		};
		const row = (u: TestUser) =>
			items.find((r) => r.player.steamId === u.steamId)?.player;
		expect(row(owner)?.guild?.tag).toBe(guild.tag);
		expect(row(loner)?.guild).toBeNull();
	});

	test("GET /me lists the membership and open invites", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "invite" });
		const player = await makeUser();
		await call("POST", `/${guild.tag}/invites`, owner, {
			body: { steamId: player.steamId },
		});
		const mine = (await (await call("GET", "/me", player)).json()) as {
			invites: { guild: { tag: string } }[];
			membership: unknown;
		};
		expect(mine.membership).toBeNull();
		expect(mine.invites.map((i) => i.guild.tag)).toEqual([guild.tag]);
		const own = (await (await call("GET", "/me", owner)).json()) as {
			membership: { rank: string } | null;
		};
		expect(own.membership?.rank).toBe("owner");
		expect((await call("GET", "/me", null)).status).toBe(401);
	});
});

describe("staff rename, new owner and disband", () => {
	test("a new owner: only an admin, and only while the owner is banned for good", async () => {
		const { guild, member, officer, owner } = await crew();
		const path = `/admin/${guild.id}/owner`;
		const body = { reason: "owner banned", userId: officer.id };
		const mod = await makeUser({ role: "mod" });
		expect((await call("POST", path, mod, { body })).status).toBe(403);
		const admin = await makeUser({ role: "admin" });
		const early = await call("POST", path, admin, { body });
		expect(await errorCode(early)).toBe("OWNER_NOT_BANNED");

		const banOf = (user: TestUser) => ({
			bannedById: admin.id,
			createdAt: new Date(),
			lengthSeconds: 0,
			permanent: true,
			reason: "cheating",
			steamId: user.steamId,
			userId: user.id,
		});
		await BanModel.create([banOf(owner), banOf(member)]);
		const toBanned = await call("POST", path, admin, {
			body: { ...body, userId: member.id },
		});
		expect(await errorCode(toBanned)).toBe("MEMBER_BANNED");
		const toOwner = await call("POST", path, admin, {
			body: { ...body, userId: owner.id },
		});
		expect(await errorCode(toOwner)).toBe("ALREADY_OWNER");
		expect(await rankOf(owner)).toBe("owner");

		expect((await call("POST", path, admin, { body })).status).toBe(200);
		expect(await rankOf(officer)).toBe("owner");
		expect(await rankOf(owner)).toBe("officer");
		const stored = await GuildModel.findById(guild.id).lean<{
			ownerId: unknown;
		}>();
		expect(String(stored?.ownerId)).toBe(officer.id);
		expect(
			await ServerLogModel.countDocuments({
				actorId: admin.id,
				message: { $regex: "gave guild" },
			})
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: officer.id,
				type: "guild.owner",
			})
		).toBe(1);
	});

	test("rename needs mod and a reason, and is written to the staff log", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const body = { reason: "offensive tag", tag: "CLEAN" };
		const asUser = await call("PATCH", `/admin/${guild.id}`, owner, { body });
		expect(asUser.status).toBe(403);
		const mod = await makeUser({ role: "mod" });
		const noReason = await call("PATCH", `/admin/${guild.id}`, mod, {
			body: { tag: "CLEAN" },
		});
		expect(noReason.status).toBe(400);
		const noKey = await call("PATCH", `/admin/${guild.id}`, mod, {
			body,
			key: null,
		});
		expect(noKey.status).toBe(400);
		const res = await call("PATCH", `/admin/${guild.id}`, mod, { body });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { guild: { tag: string } }).guild.tag).toBe(
			"CLEAN"
		);
		const log = await ServerLogModel.findOne({
			actorId: mod.id,
			message: { $regex: "renamed guild" },
		}).lean<{ message: string }>();
		expect(log?.message).toContain("[CLEAN]");
		expect(log?.message).toContain("offensive tag");
		expect(
			await NotificationModel.countDocuments({
				recipientId: owner.id,
				type: "guild.renamed",
			})
		).toBe(1);
	});

	test("disband needs admin; a mod is refused", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const member = await makeUser();
		await call("POST", `/${guild.tag}/join`, member);
		const body = { reason: "rule break" };
		const mod = await makeUser({ role: "mod" });
		expect(
			(await call("DELETE", `/admin/${guild.id}`, mod, { body })).status
		).toBe(403);
		const admin = await makeUser({ role: "admin" });
		const res = await call("DELETE", `/admin/${guild.id}`, admin, { body });
		expect(res.status).toBe(200);
		expect(await GuildModel.exists({ _id: guild.id })).toBeNull();
		expect(await rankOf(member)).toBeNull();
		expect(
			await ServerLogModel.countDocuments({
				actorId: admin.id,
				message: { $regex: "disbanded guild" },
			})
		).toBe(1);
		const missing = await call("DELETE", `/admin/${guild.id}`, admin, { body });
		expect(missing.status).toBe(404);
	});
});
