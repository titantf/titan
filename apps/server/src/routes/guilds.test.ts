// HTTP tests for /api/guilds, part 1: create, join / request / invite and
// the seat cap. Part 2 (ranks, kick, leave, transfer, settings, disband,
// the guild page, the leaderboard, staff tools) is guilds-ranks.test.ts.
// Every permission rule of the rank table (guildCan / canKickRank) is
// exercised through the API, both the allowed and the refused side.
import { describe, expect, test } from "bun:test";

import {
	GUILD_BASE_SEATS,
	GUILD_MAX_SEATS,
} from "@hype/contracts/guilds-rules";

import {
	call,
	createGuild,
	crew,
	db,
	errorCode,
	makeUser,
	rankOf,
	registerGuildTestDb,
} from "./guilds-test-kit";

const {
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	mongoose,
	NotificationModel,
} = db;

registerGuildTestDb();

describe("create", () => {
	test("creates the guild with the creator as owner; tag is upper-cased", async () => {
		const owner = await makeUser();
		const res = await call("POST", "/", owner, {
			body: {
				color: "#ef4444",
				emblem: "skull",
				name: "  Red   Raiders ",
				tag: "rr1",
			},
		});
		expect(res.status).toBe(201);
		const { guild } = (await res.json()) as {
			guild: { memberCount: number; name: string; tag: string };
		};
		expect(guild).toMatchObject({
			memberCount: 1,
			name: "Red Raiders",
			tag: "RR1",
		});
		expect(await rankOf(owner)).toBe("owner");
	});

	test("one guild per player; tag and name are unique case-insensitively", async () => {
		const owner = await makeUser();
		const first = await createGuild(owner, { name: "Blue Moon", tag: "BLU1" });
		const again = await call("POST", "/", owner, {
			body: { color: "#3b82f6", emblem: "star", name: "Other", tag: "OTH1" },
		});
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("ALREADY_IN_GUILD");

		const other = await makeUser();
		const sameTag = await call("POST", "/", other, {
			body: { color: "#3b82f6", emblem: "star", name: "Fresh", tag: "blu1" },
		});
		expect(await errorCode(sameTag)).toBe("GUILD_TAG_TAKEN");
		const sameName = await call("POST", "/", other, {
			body: {
				color: "#3b82f6",
				emblem: "star",
				name: "blue MOON",
				tag: "NEW1",
			},
		});
		expect(await errorCode(sameName)).toBe("GUILD_NAME_TAKEN");
		expect(first.tag).toBe("BLU1");
	});

	test("reserved tags, bad names and colours outside the palette are refused", async () => {
		const owner = await makeUser();
		const statuses = await Promise.all(
			[
				{ color: "#3b82f6", emblem: "star", name: "Staff Team", tag: "admin" },
				{ color: "#3b82f6", emblem: "star", name: "Bad!Name", tag: "BAD1" },
				{ color: "#123456", emblem: "star", name: "Colour", tag: "COL1" },
			].map(async (body) => (await call("POST", "/", owner, { body })).status)
		);
		expect(statuses).toEqual([400, 400, 400]);
	});

	test("signed out is 401; a create without Idempotency-Key is refused", async () => {
		const body = {
			color: "#3b82f6",
			emblem: "star",
			name: "Nobody",
			tag: "NB1",
		};
		expect((await call("POST", "/", null, { body })).status).toBe(401);
		const user = await makeUser();
		const res = await call("POST", "/", user, { body, key: null });
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
	});
});

describe("join, request, invite", () => {
	test("open guild: join at once; already in a guild is refused", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const player = await makeUser();
		const res = await call("POST", `/${guild.tag}/join`, player);
		expect(await res.json()).toEqual({ status: "joined" });
		const again = await call("POST", `/${guild.tag}/join`, player);
		expect(await errorCode(again)).toBe("ALREADY_MEMBER");
		const other = await createGuild(await makeUser());
		const second = await call("POST", `/${other.tag}/join`, player);
		expect(await errorCode(second)).toBe("ALREADY_IN_GUILD");
	});

	test("request guild: a request waits for an officer; members cannot answer it", async () => {
		const { guild, member, officer, owner } = await crew();
		await call("PATCH", `/${guild.tag}`, owner, {
			body: { joinMode: "request" },
		});
		const player = await makeUser();
		const res = await call("POST", `/${guild.tag}/join`, player);
		expect(await res.json()).toEqual({ status: "requested" });
		// A retry is not an error.
		expect(
			await (await call("POST", `/${guild.tag}/join`, player)).json()
		).toEqual({ status: "requested" });
		expect(
			await NotificationModel.countDocuments({ type: "guild.request" })
		).toBeGreaterThanOrEqual(2);

		const byMember = await call(
			"POST",
			`/${guild.tag}/requests/${player.id}/accept`,
			member
		);
		expect(byMember.status).toBe(403);
		expect(await errorCode(byMember)).toBe("GUILD_RANK_TOO_LOW");

		const byOfficer = await call(
			"POST",
			`/${guild.tag}/requests/${player.id}/accept`,
			officer
		);
		expect(byOfficer.status).toBe(200);
		expect(await rankOf(player)).toBe("member");
		expect(await GuildPendingModel.countDocuments({ userId: player.id })).toBe(
			0
		);
	});

	test("declined and withdrawn requests leave no row", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "request" });
		const a = await makeUser();
		const b = await makeUser();
		await call("POST", `/${guild.tag}/join`, a);
		await call("POST", `/${guild.tag}/join`, b);
		expect(
			(await call("POST", `/${guild.tag}/requests/${a.id}/decline`, owner))
				.status
		).toBe(200);
		expect((await call("DELETE", `/${guild.tag}/pending`, b)).status).toBe(200);
		expect(await GuildPendingModel.countDocuments({ guildId: guild.id })).toBe(
			0
		);
	});

	test("invite-only: refused without an invite, joined with one", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "invite" });
		const player = await makeUser();
		const refused = await call("POST", `/${guild.tag}/join`, player);
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("GUILD_INVITE_ONLY");

		const invite = await call("POST", `/${guild.tag}/invites`, owner, {
			body: { steamId: player.steamId },
		});
		expect(await invite.json()).toEqual({ status: "invited" });
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.id,
				type: "guild.invite",
			})
		).toBe(1);
		const joined = await call("POST", `/${guild.tag}/join`, player);
		expect(await joined.json()).toEqual({ status: "joined" });
	});

	test("only officers and the owner invite; outsiders are not members", async () => {
		const { guild, member, officer } = await crew();
		const target = await makeUser();
		const outsider = await makeUser();
		const byMember = await call("POST", `/${guild.tag}/invites`, member, {
			body: { steamId: target.steamId },
		});
		expect(await errorCode(byMember)).toBe("GUILD_RANK_TOO_LOW");
		const byOutsider = await call("POST", `/${guild.tag}/invites`, outsider, {
			body: { steamId: target.steamId },
		});
		expect(byOutsider.status).toBe(403);
		expect(await errorCode(byOutsider)).toBe("NOT_A_MEMBER");
		const byOfficer = await call("POST", `/${guild.tag}/invites`, officer, {
			body: { steamId: target.steamId },
		});
		expect(await byOfficer.json()).toEqual({ status: "invited" });
		const revokeByMember = await call(
			"DELETE",
			`/${guild.tag}/invites/${target.id}`,
			member
		);
		expect(revokeByMember.status).toBe(403);
		const revoke = await call(
			"DELETE",
			`/${guild.tag}/invites/${target.id}`,
			officer
		);
		expect(revoke.status).toBe(200);
		expect(await GuildPendingModel.countDocuments({ userId: target.id })).toBe(
			0
		);
	});
});

describe("seats (member cap)", () => {
	test("a new guild has the base seats; summary and page show them", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const doc = await GuildModel.findById(guild.id).lean<{ seats: number }>();
		expect(doc?.seats).toBe(GUILD_BASE_SEATS);
		const page = (await (await call("GET", `/${guild.tag}`, null)).json()) as {
			guild: { memberCap: number };
		};
		expect(page.guild.memberCap).toBe(GUILD_BASE_SEATS);
	});

	test("a full guild refuses joins, requests, invites and accepts", async () => {
		const owner = await makeUser();
		const open = await createGuild(owner);
		await GuildModel.updateOne(
			{ _id: open.id },
			{ $set: { memberCount: GUILD_BASE_SEATS } }
		);
		const player = await makeUser();
		const res = await call("POST", `/${open.tag}/join`, player);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("GUILD_FULL");
		expect(await rankOf(player)).toBeNull();
		const invite = await call("POST", `/${open.tag}/invites`, owner, {
			body: { steamId: player.steamId },
		});
		expect(await errorCode(invite)).toBe("GUILD_FULL");

		const owner2 = await makeUser();
		const req = await createGuild(owner2, { joinMode: "request" });
		await call("POST", `/${req.tag}/join`, player);
		await GuildModel.updateOne(
			{ _id: req.id },
			{ $set: { memberCount: GUILD_BASE_SEATS } }
		);
		const accept = await call(
			"POST",
			`/${req.tag}/requests/${player.id}/accept`,
			owner2
		);
		expect(await errorCode(accept)).toBe("GUILD_FULL");
		expect(await rankOf(player)).toBeNull();
		const late = await makeUser();
		const lateRequest = await call("POST", `/${req.tag}/join`, late);
		expect(await errorCode(lateRequest)).toBe("GUILD_FULL");
	});

	test("bought seats raise the cap; the guard never reads past the max", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		await GuildModel.updateOne(
			{ _id: guild.id },
			{ $set: { memberCount: GUILD_BASE_SEATS, seats: GUILD_BASE_SEATS + 5 } }
		);
		const player = await makeUser();
		expect((await call("POST", `/${guild.tag}/join`, player)).status).toBe(200);
		// A corrupt row above the max (written around the schema) still stops at it.
		await GuildModel.collection.updateOne(
			{ _id: new mongoose.Types.ObjectId(guild.id) },
			{ $set: { memberCount: GUILD_MAX_SEATS, seats: 999 } }
		);
		const extra = await makeUser();
		const res = await call("POST", `/${guild.tag}/join`, extra);
		expect(await errorCode(res)).toBe("GUILD_FULL");
	});

	test("rows from before seats read as the base", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		await GuildModel.collection.updateOne(
			{ _id: new mongoose.Types.ObjectId(guild.id) },
			{ $set: { memberCount: GUILD_BASE_SEATS }, $unset: { seats: 1 } }
		);
		const res = await call("POST", `/${guild.tag}/join`, await makeUser());
		expect(await errorCode(res)).toBe("GUILD_FULL");
	});

	test("players cannot set seats through create or settings", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { seats: GUILD_MAX_SEATS });
		const patch = await call("PATCH", `/${guild.tag}`, owner, {
			body: { description: "More room please", seats: GUILD_MAX_SEATS },
		});
		expect(patch.status).toBe(200);
		const doc = await GuildModel.findById(guild.id).lean<{ seats: number }>();
		expect(doc?.seats).toBe(GUILD_BASE_SEATS);
	});

	test("concurrent joins never pass the seats", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		await GuildModel.updateOne(
			{ _id: guild.id },
			{ $set: { memberCount: GUILD_BASE_SEATS - 2 } }
		);
		const players = await Promise.all([1, 2, 3, 4].map(() => makeUser()));
		const results = await Promise.all(
			players.map((p) => call("POST", `/${guild.tag}/join`, p))
		);
		const joined = results.filter((r) => r.status === 200).length;
		// Losers get GUILD_FULL (or a retryable 503 if write conflicts outlast
		// the retries); never one member over the seats.
		expect(joined).toBeGreaterThanOrEqual(1);
		expect(joined).toBeLessThanOrEqual(2);
		const doc = await GuildModel.findById(guild.id).lean<{
			memberCount: number;
		}>();
		expect(doc?.memberCount).toBe(GUILD_BASE_SEATS - 2 + joined);
		expect(await GuildMemberModel.countDocuments({ guildId: guild.id })).toBe(
			1 + joined
		);
	});
});
