// HTTP tests for /api/factions: ranks, kick, leave, transfer, the faction
// page and leaderboard, and the staff rename / disband routes (create, join
// and the member cap are in factions.test.ts).
import { describe, expect, test } from "bun:test";
import type { TestUser } from "./factions-test-kit";
import {
	app,
	call,
	clearCache,
	createFaction,
	crew,
	errorCode,
	FactionModel,
	makeUser,
	NotificationModel,
	rankOf,
	ServerLogModel,
	ServerPlaytimeModel,
} from "./factions-test-kit";

describe("ranks, kick, leave, transfer", () => {
	test("only the owner promotes and demotes; the owner's rank is not editable", async () => {
		const { faction, member, officer, owner } = await crew();
		const byOfficer = await call(
			"PUT",
			`/${faction.tag}/members/${member.id}/rank`,
			officer,
			{ body: { rank: "officer" } }
		);
		expect(await errorCode(byOfficer)).toBe("FACTION_RANK_TOO_LOW");
		const ownerRank = await call(
			"PUT",
			`/${faction.tag}/members/${owner.id}/rank`,
			owner,
			{ body: { rank: "member" } }
		);
		expect(await errorCode(ownerRank)).toBe("CANNOT_CHANGE_OWNER_RANK");
		const demote = await call(
			"PUT",
			`/${faction.tag}/members/${officer.id}/rank`,
			owner,
			{ body: { rank: "member" } }
		);
		expect(demote.status).toBe(200);
		expect(await rankOf(officer)).toBe("member");
	});

	test("kick: officer removes members only; owner removes officers; nobody removes the owner", async () => {
		const { faction, member, officer, owner } = await crew();
		const other = await makeUser();
		await call("POST", `/${faction.tag}/join`, other);
		await call("PUT", `/${faction.tag}/members/${other.id}/rank`, owner, {
			body: { rank: "officer" },
		});

		const officerOnOfficer = await call(
			"DELETE",
			`/${faction.tag}/members/${other.id}`,
			officer
		);
		expect(await errorCode(officerOnOfficer)).toBe("FACTION_RANK_TOO_LOW");
		const officerOnOwner = await call(
			"DELETE",
			`/${faction.tag}/members/${owner.id}`,
			officer
		);
		expect(await errorCode(officerOnOwner)).toBe("FACTION_RANK_TOO_LOW");
		const memberOnMember = await call(
			"DELETE",
			`/${faction.tag}/members/${officer.id}`,
			member
		);
		expect(memberOnMember.status).toBe(403);
		const self = await call(
			"DELETE",
			`/${faction.tag}/members/${owner.id}`,
			owner
		);
		expect(await errorCode(self)).toBe("CANNOT_KICK_SELF");

		const officerOnMember = await call(
			"DELETE",
			`/${faction.tag}/members/${member.id}`,
			officer
		);
		expect(officerOnMember.status).toBe(200);
		expect(await rankOf(member)).toBeNull();
		expect(
			await NotificationModel.countDocuments({
				recipientId: member.id,
				type: "faction.kicked",
			})
		).toBe(1);
		const ownerOnOfficer = await call(
			"DELETE",
			`/${faction.tag}/members/${other.id}`,
			owner
		);
		expect(ownerOnOfficer.status).toBe(200);
		const doc = await FactionModel.findById(faction.id).lean<{
			memberCount: number;
		}>();
		expect(doc?.memberCount).toBe(2);
	});

	test("members leave; the owner cannot leave until the faction is handed over", async () => {
		const { faction, member, officer, owner } = await crew();
		expect((await call("POST", `/${faction.tag}/leave`, member)).status).toBe(
			200
		);
		const ownerLeave = await call("POST", `/${faction.tag}/leave`, owner);
		expect(await errorCode(ownerLeave)).toBe("OWNER_CANNOT_LEAVE");

		const byOfficer = await call("POST", `/${faction.tag}/transfer`, officer, {
			body: { userId: owner.id },
		});
		expect(await errorCode(byOfficer)).toBe("FACTION_RANK_TOO_LOW");
		const toOutsider = await call("POST", `/${faction.tag}/transfer`, owner, {
			body: { userId: member.id },
		});
		expect(await errorCode(toOutsider)).toBe("MEMBER_NOT_FOUND");
		const transfer = await call("POST", `/${faction.tag}/transfer`, owner, {
			body: { userId: officer.id },
		});
		expect(transfer.status).toBe(200);
		expect(await rankOf(officer)).toBe("owner");
		expect(await rankOf(owner)).toBe("officer");
		const doc = await FactionModel.findById(faction.id).lean<{
			ownerId: unknown;
		}>();
		expect(String(doc?.ownerId)).toBe(officer.id);
		expect((await call("POST", `/${faction.tag}/leave`, owner)).status).toBe(
			200
		);
	});
});

describe("faction page and leaderboard", () => {
	test("viewer fields; pending lists only for officers and the owner", async () => {
		const { faction, member, officer } = await crew();
		await FactionModel.updateOne(
			{ _id: faction.id },
			{ $set: { joinMode: "request" } }
		);
		const player = await makeUser();
		await call("POST", `/${faction.tag}/join`, player);

		const asOfficer = (await (
			await call("GET", `/${faction.tag.toLowerCase()}`, officer)
		).json()) as {
			members: { rank: string }[];
			pending: { requests: unknown[] } | null;
			viewer: { rank: string | null };
		};
		expect(asOfficer.viewer.rank).toBe("officer");
		expect(asOfficer.pending?.requests).toHaveLength(1);
		expect(asOfficer.members.map((m) => m.rank)).toEqual([
			"owner",
			"officer",
			"member",
		]);

		const asMember = (await (
			await call("GET", `/${faction.tag}`, member)
		).json()) as { pending: unknown };
		expect(asMember.pending).toBeNull();

		const asPlayer = (await (
			await call("GET", `/${faction.tag}`, player)
		).json()) as { viewer: { canJoin: boolean; pending: string | null } };
		expect(asPlayer.viewer).toMatchObject({
			canJoin: true,
			pending: "request",
		});

		const anonymous = await call("GET", `/${faction.tag}`, null);
		expect(anonymous.status).toBe(200);
		expect((await call("GET", "/ZZZZZ", null)).status).toBe(404);
	});

	test("the leaderboard sums members' XP and play time, highest first", async () => {
		const rich = await makeUser({ score: 900_000 });
		const poor = await makeUser({ score: 10 });
		const richFaction = await createFaction(rich);
		const poorFaction = await createFaction(poor);
		const helper = await makeUser({ score: 100_000 });
		await ServerPlaytimeModel.create({ steamId: helper.steamId, total: 7200 });
		await call("POST", `/${richFaction.tag}/join`, helper);

		const res = await call("GET", "/?limit=100", null);
		expect(res.headers.get("cache-control")).toContain("public");
		const page = (await res.json()) as {
			items: {
				playtimeHours: number;
				position: number;
				score: number;
				tag: string;
			}[];
		};
		const richRow = page.items.find((f) => f.tag === richFaction.tag);
		const poorRow = page.items.find((f) => f.tag === poorFaction.tag);
		expect(richRow).toMatchObject({ playtimeHours: 2, score: 1_000_000 });
		expect(richRow?.position).toBeLessThan(poorRow?.position ?? 0);

		const search = (await (
			await call("GET", `/?q=${richFaction.tag.toLowerCase()}`, null)
		).json()) as { items: { position: number | null; tag: string }[] };
		expect(search.items[0]).toMatchObject({
			position: null,
			tag: richFaction.tag,
		});
	});

	test("the overall leaderboard shows the tag next to members' names", async () => {
		const owner = await makeUser({ score: 5_000_000 });
		const faction = await createFaction(owner);
		const loner = await makeUser({ score: 4_999_999 });
		clearCache("lb:");
		const res = await app.request("/api/stats/leaderboards/overall?limit=100");
		const { items } = (await res.json()) as {
			items: {
				player: { faction?: { tag: string } | null; steamId: string };
			}[];
		};
		const row = (u: TestUser) =>
			items.find((r) => r.player.steamId === u.steamId)?.player;
		expect(row(owner)?.faction?.tag).toBe(faction.tag);
		expect(row(loner)?.faction).toBeNull();
	});

	test("GET /me lists the membership and open invites", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner, { joinMode: "invite" });
		const player = await makeUser();
		await call("POST", `/${faction.tag}/invites`, owner, {
			body: { steamId: player.steamId },
		});
		const mine = (await (await call("GET", "/me", player)).json()) as {
			invites: { faction: { tag: string } }[];
			membership: unknown;
		};
		expect(mine.membership).toBeNull();
		expect(mine.invites.map((i) => i.faction.tag)).toEqual([faction.tag]);
		const own = (await (await call("GET", "/me", owner)).json()) as {
			membership: { rank: string } | null;
		};
		expect(own.membership?.rank).toBe("owner");
		expect((await call("GET", "/me", null)).status).toBe(401);
	});
});

describe("staff rename and disband", () => {
	test("rename needs mod and a reason, and is written to the staff log", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner);
		const body = { reason: "offensive tag", tag: "CLEAN" };
		const asUser = await call("PATCH", `/admin/${faction.id}`, owner, { body });
		expect(asUser.status).toBe(403);
		const mod = await makeUser({ role: "mod" });
		const noReason = await call("PATCH", `/admin/${faction.id}`, mod, {
			body: { tag: "CLEAN" },
		});
		expect(noReason.status).toBe(400);
		const noKey = await call("PATCH", `/admin/${faction.id}`, mod, {
			body,
			key: null,
		});
		expect(noKey.status).toBe(400);
		const res = await call("PATCH", `/admin/${faction.id}`, mod, { body });
		expect(res.status).toBe(200);
		expect(
			((await res.json()) as { faction: { tag: string } }).faction.tag
		).toBe("CLEAN");
		const log = await ServerLogModel.findOne({
			actorId: mod.id,
			message: { $regex: "renamed faction" },
		}).lean<{ message: string }>();
		expect(log?.message).toContain("[CLEAN]");
		expect(log?.message).toContain("offensive tag");
		expect(
			await NotificationModel.countDocuments({
				recipientId: owner.id,
				type: "faction.renamed",
			})
		).toBe(1);
	});

	test("disband needs admin; a mod is refused", async () => {
		const owner = await makeUser();
		const faction = await createFaction(owner);
		const member = await makeUser();
		await call("POST", `/${faction.tag}/join`, member);
		const body = { reason: "rule break" };
		const mod = await makeUser({ role: "mod" });
		expect(
			(await call("DELETE", `/admin/${faction.id}`, mod, { body })).status
		).toBe(403);
		const admin = await makeUser({ role: "admin" });
		const res = await call("DELETE", `/admin/${faction.id}`, admin, { body });
		expect(res.status).toBe(200);
		expect(await FactionModel.exists({ _id: faction.id })).toBeNull();
		expect(await rankOf(member)).toBeNull();
		expect(
			await ServerLogModel.countDocuments({
				actorId: admin.id,
				message: { $regex: "disbanded faction" },
			})
		).toBe(1);
		const missing = await call("DELETE", `/admin/${faction.id}`, admin, {
			body,
		});
		expect(missing.status).toBe(404);
	});
});
