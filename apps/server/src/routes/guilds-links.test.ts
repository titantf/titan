// Guild invite links and the invite search over HTTP (issue #688): who may
// make, see and cancel links, what an ended, used up or cancelled link
// answers, the race for the last use and the last seat, and what the search
// says about each player.
import { describe, expect, spyOn, test } from "bun:test";
import {
	GUILD_MAX_OPEN_LINKS,
	type GuildInviteSearch,
	type GuildLink,
	type GuildLinkPreview,
	type GuildLinks,
} from "@hype/contracts/guild-social";

import {
	call,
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
	FollowModel,
	GuildEventModel,
	GuildInviteLinkModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	ProfileModel,
} = db;

registerGuildTestDb();

const makeLink = async (
	user: TestUser,
	tag: string,
	body: { days: number; maxUses: number | null } = { days: 7, maxUses: null }
): Promise<GuildLink> => {
	const res = await call("POST", `/${tag}/links`, user, { body });
	expect(res.status).toBe(201);
	return (await res.json()) as GuildLink;
};

const joinLink = (code: string, user: TestUser | null) =>
	call("POST", `/invite-links/${code}/join`, user);

const usesOf = async (id: string) =>
	(await GuildInviteLinkModel.findById(id).lean<{ uses: number }>())?.uses;

describe("invite links: permissions", () => {
	test("officer and owner make, list and cancel; member and outsider cannot", async () => {
		const { guild, member, officer, owner } = await crew();
		const outsider = await makeUser();
		const body = { days: 1, maxUses: 5 };
		for (const user of [member, outsider]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const res = await call("POST", `/${guild.tag}/links`, user, { body });
			expect(res.status).toBe(403);
			const list = await call("GET", `/${guild.tag}/links`, user);
			expect(list.status).toBe(403);
		}
		expect(
			(await call("POST", `/${guild.tag}/links`, null, { body })).status
		).toBe(401);
		expect((await call("GET", `/${guild.tag}/links`, null)).status).toBe(401);

		const link = await makeLink(officer, guild.tag, body);
		expect(link.maxUses).toBe(5);
		expect(link.uses).toBe(0);
		expect(link.by?.userId).toBe(officer.id);
		const end = Date.parse(link.expiresAt) - Date.parse(link.createdAt);
		expect(Math.abs(end - 24 * 3_600_000)).toBeLessThan(5000);

		const denied = await call(
			"DELETE",
			`/${guild.tag}/links/${link.id}`,
			member
		);
		expect(denied.status).toBe(403);
		const listed = (await (
			await call("GET", `/${guild.tag}/links`, owner)
		).json()) as GuildLinks;
		expect(listed.items.map((l) => l.code)).toEqual([link.code]);

		// The owner may cancel an officer's link; then nobody gets in through it.
		expect(
			(await call("DELETE", `/${guild.tag}/links/${link.id}`, owner)).status
		).toBe(200);
		const late = await joinLink(link.code, outsider);
		expect(late.status).toBe(404);
		expect(await errorCode(late)).toBe("GUILD_LINK_NOT_FOUND");
		expect(await rankOf(outsider)).toBeNull();
	});

	test("an officer of another guild cannot see or cancel a guild's links", async () => {
		const a = await crew();
		const b = await crew();
		const link = await makeLink(a.owner, a.guild.tag);
		// Through their own guild's path the id is not theirs: nothing happens.
		await call("DELETE", `/${b.guild.tag}/links/${link.id}`, b.officer);
		expect(await GuildInviteLinkModel.countDocuments({ _id: link.id })).toBe(1);
		expect(
			(await call("DELETE", `/${a.guild.tag}/links/${link.id}`, b.officer))
				.status
		).toBe(403);
	});

	test("links of an officer who is demoted, removed or leaves stop working", async () => {
		const { guild, officer, owner } = await crew();
		const demoted = await makeLink(officer, guild.tag);
		const kept = await makeLink(owner, guild.tag);
		const rank = (value: string) =>
			call("PUT", `/${guild.tag}/members/${officer.id}/rank`, owner, {
				body: { rank: value },
			});
		expect((await rank("member")).status).toBe(200);
		expect(
			(await call("GET", `/invite-links/${demoted.code}`, null)).status
		).toBe(404);
		expect((await rank("officer")).status).toBe(200);
		const kicked = await makeLink(officer, guild.tag);
		expect(
			(await call("DELETE", `/${guild.tag}/members/${officer.id}`, owner))
				.status
		).toBe(200);
		expect((await joinLink(kicked.code, officer)).status).toBe(404);
		expect((await call("GET", `/invite-links/${kept.code}`, null)).status).toBe(
			200
		);
	});

	test("an officer demoted at the same moment makes no link and no invite (#4597)", async () => {
		const outsider = await makeUser();
		const attempts = [
			{ body: { days: 7, maxUses: null }, path: "links" },
			{ body: { steamId: outsider.steamId }, path: "invites" },
		];
		for (const { body, path } of attempts) {
			// biome-ignore lint/performance/noAwaitInLoops: one spy at a time
			const { guild, officer, owner } = await crew();
			const original = GuildMemberModel.updateOne as unknown as (
				...args: unknown[]
			) => unknown;
			let demoted = 0;
			// After the officer's rank was read, before their row is written.
			const spy = spyOn(GuildMemberModel, "updateOne").mockImplementation(
				(async (...args: unknown[]) => {
					if (demoted === 0) {
						demoted = -1;
						const res = await call(
							"PUT",
							`/${guild.tag}/members/${officer.id}/rank`,
							owner,
							{ body: { rank: "member" } }
						);
						demoted = res.status;
					}
					return await original.apply(GuildMemberModel, args);
				}) as never
			);
			try {
				const res = await call("POST", `/${guild.tag}/${path}`, officer, {
					body,
				});
				expect(demoted).toBe(200);
				expect(res.status).toBe(403);
			} finally {
				spy.mockRestore();
			}
			expect(await rankOf(officer)).toBe("member");
			const mine = { byId: officer.id };
			expect(await GuildInviteLinkModel.countDocuments(mine)).toBe(0);
			expect(await GuildPendingModel.countDocuments(mine)).toBe(0);
		}
	});

	test("only the offered lengths and a sane use limit; open links are capped", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		for (const body of [
			{ days: 2, maxUses: null },
			{ days: 7, maxUses: 0 },
			{ days: 7, maxUses: 101 },
			{ days: 7 },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const res = await call("POST", `/${guild.tag}/links`, owner, { body });
			expect(res.status).toBe(400);
		}
		const row = await GuildModel.findOne({ tag: guild.tag }, "_id");
		await GuildInviteLinkModel.insertMany(
			Array.from({ length: GUILD_MAX_OPEN_LINKS }, (_, i) => ({
				byId: owner.id,
				code: `capped${guild.tag}${String(i).padStart(2, "0")}`,
				expiresAt: new Date(Date.now() + 60_000),
				guildId: row?._id,
			}))
		);
		const over = await call("POST", `/${guild.tag}/links`, owner, {
			body: { days: 7, maxUses: null },
		});
		expect(over.status).toBe(409);
		expect(await errorCode(over)).toBe("GUILD_LINK_LIMIT");
	});
});

describe("invite links: two officers at once", () => {
	test("the last free link goes to one of them", async () => {
		const { guild, officer, owner } = await crew();
		const row = await GuildModel.findOne({ tag: guild.tag }, "_id");
		await GuildInviteLinkModel.insertMany(
			Array.from({ length: GUILD_MAX_OPEN_LINKS - 1 }, (_, i) => ({
				byId: owner.id,
				code: `atonce${guild.tag}${String(i).padStart(2, "0")}`,
				expiresAt: new Date(Date.now() + 60_000),
				guildId: row?._id,
			}))
		);
		const post = (user: TestUser) =>
			call("POST", `/${guild.tag}/links`, user, {
				body: { days: 7, maxUses: null },
			});
		const original = GuildInviteLinkModel.countDocuments as unknown as (
			...args: unknown[]
		) => unknown;
		let other = 0;
		// The owner's whole request, after the officer's transaction has begun.
		const afterOther = async (...args: unknown[]) => {
			if (other === 0) {
				other = -1;
				other = (await post(owner)).status;
			}
			return await original.apply(GuildInviteLinkModel, args);
		};
		const spy = spyOn(GuildInviteLinkModel, "countDocuments");
		spy.mockImplementation(afterOther as never);
		try {
			const res = await post(officer);
			expect(other).toBe(201);
			expect(res.status).toBe(409);
			expect(await errorCode(res)).toBe("GUILD_LINK_LIMIT");
		} finally {
			spy.mockRestore();
		}
		expect(
			await GuildInviteLinkModel.countDocuments({ guildId: row?._id })
		).toBe(GUILD_MAX_OPEN_LINKS);
	});
});

describe("invite links: joining", () => {
	test("anyone sees the guild; a player joins an invite-only guild through it", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "invite" });
		const link = await makeLink(owner, guild.tag, { days: 7, maxUses: 5 });
		const player = await makeUser();

		const open = await call("GET", `/invite-links/${link.code}`, null);
		expect(open.status).toBe(200);
		const preview = (await open.json()) as GuildLinkPreview;
		expect(preview.guild.tag).toBe(guild.tag);
		expect(preview.usesLeft).toBe(5);
		expect(preview.viewer).toEqual({ guildTag: null, signedIn: false });

		expect((await joinLink(link.code, null)).status).toBe(401);
		const joined = await joinLink(link.code, player);
		expect(joined.status).toBe(200);
		expect(await joined.json()).toEqual({ tag: guild.tag });
		expect(await rankOf(player)).toBe("member");
		expect(await usesOf(link.id)).toBe(1);
		const logged = await GuildEventModel.findOne({
			kind: "joined",
			userId: player.id,
		}).lean<{ byId: unknown; via: string }>();
		expect(logged?.via).toBe("link");
		expect(String(logged?.byId)).toBe(owner.id);

		// A second press changes nothing and uses nothing up.
		const again = await joinLink(link.code, player);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("ALREADY_MEMBER");
		expect(await usesOf(link.id)).toBe(1);
		const mine = (await (
			await call("GET", `/invite-links/${link.code}`, player)
		).json()) as GuildLinkPreview;
		expect(mine.viewer).toEqual({ guildTag: guild.tag, signedIn: true });
	});

	test("a player in another guild cannot join", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const link = await makeLink(owner, guild.tag);
		const { member } = await crew();
		const res = await joinLink(link.code, member);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("ALREADY_IN_GUILD");
		expect(await usesOf(link.id)).toBe(0);
	});

	test("an ended link, a used up link and a made-up code all answer 404", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const ended = await makeLink(owner, guild.tag, { days: 1, maxUses: null });
		await GuildInviteLinkModel.updateOne(
			{ _id: ended.id },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		const usedUp = await makeLink(owner, guild.tag, { days: 1, maxUses: 1 });
		expect((await joinLink(usedUp.code, await makeUser())).status).toBe(200);

		for (const code of [ended.code, usedUp.code, "AAAAAAAAAA"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const player = await makeUser();
			const preview = await call("GET", `/invite-links/${code}`, player);
			expect(preview.status).toBe(404);
			const res = await joinLink(code, player);
			expect(res.status).toBe(404);
			expect(await errorCode(res)).toBe("GUILD_LINK_NOT_FOUND");
			expect(await rankOf(player)).toBeNull();
		}
		// Neither is on the officers' list any more.
		const listed = (await (
			await call("GET", `/${guild.tag}/links`, owner)
		).json()) as GuildLinks;
		expect(listed.items).toEqual([]);
	});

	test("race on the last use: exactly one player gets in", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const link = await makeLink(owner, guild.tag, { days: 7, maxUses: 1 });
		const players = await Promise.all(
			Array.from({ length: 6 }, () => makeUser())
		);
		const results = await Promise.all(
			players.map((p) => joinLink(link.code, p))
		);
		const codes = results.map((r) => r.status).sort();
		expect(codes).toEqual([200, 404, 404, 404, 404, 404]);
		const ranks = await Promise.all(players.map(rankOf));
		expect(ranks.filter((r) => r === "member")).toHaveLength(1);
		expect(await usesOf(link.id)).toBe(1);
		const row = await GuildModel.findOne(
			{ tag: guild.tag },
			"memberCount"
		).lean<{ memberCount: number }>();
		expect(row?.memberCount).toBe(2);
	});

	test("race on the last seat: a link without a limit never overfills", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		await GuildModel.updateOne(
			{ tag: guild.tag },
			[{ $set: { memberCount: { $subtract: ["$seats", 1] } } }],
			{ updatePipeline: true }
		);
		const link = await makeLink(owner, guild.tag);
		const players = await Promise.all(
			Array.from({ length: 4 }, () => makeUser())
		);
		const results = await Promise.all(
			players.map((p) => joinLink(link.code, p))
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(1);
		expect(results.filter((r) => r.status === 409)).toHaveLength(3);
		expect(await usesOf(link.id)).toBe(1);
	});

	test("disbanding a guild ends its links", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const link = await makeLink(owner, guild.tag);
		expect((await call("DELETE", `/${guild.tag}`, owner)).status).toBe(200);
		expect((await call("GET", `/invite-links/${link.code}`, null)).status).toBe(
			404
		);
		expect(await GuildInviteLinkModel.countDocuments({ _id: link.id })).toBe(0);
	});
});

describe("invite search", () => {
	const search = async (user: TestUser, tag: string, q = "") => {
		const res = await call(
			"GET",
			`/${tag}/invite-search?q=${encodeURIComponent(q)}`,
			user
		);
		expect(res.status).toBe(200);
		return (await res.json()) as GuildInviteSearch;
	};

	test("members and outsiders cannot search through a guild", async () => {
		const { guild, member } = await crew();
		const path = `/${guild.tag}/invite-search?q=abc`;
		expect((await call("GET", path, member)).status).toBe(403);
		expect((await call("GET", path, await makeUser())).status).toBe(403);
		expect((await call("GET", path, null)).status).toBe(401);
	});

	test("by name or SteamID, with who can still be invited", async () => {
		const { guild, member, officer } = await crew();
		const free = await makeUser();
		const invited = await makeUser();
		const stem = `zed${guild.tag}`;
		await ProfileModel.updateOne(
			{ userId: free.id },
			{ $set: { name: `${stem} free` } }
		);
		await ProfileModel.updateOne(
			{ userId: invited.id },
			{ $set: { name: `${stem} asked` } }
		);
		await ProfileModel.updateOne(
			{ userId: member.id },
			{ $set: { name: `${stem} member` } }
		);
		const sent = await call("POST", `/${guild.tag}/invites`, officer, {
			body: { steamId: invited.steamId },
		});
		expect(sent.status).toBe(200);

		const found = await search(officer, guild.tag, stem.toUpperCase());
		expect(found.source).toBe("search");
		expect(
			Object.fromEntries(found.items.map((i) => [i.userId, i.status]))
		).toEqual({
			[free.id]: "free",
			[invited.id]: "invited",
			[member.id]: "in_guild",
		});
		const bySteam = await search(officer, guild.tag, free.steamId);
		expect(bySteam.items.map((i) => i.userId)).toEqual([free.id]);
		// Too short to search, and never yourself.
		expect((await search(officer, guild.tag, "ze")).items).toEqual([]);
		expect((await search(officer, guild.tag, officer.steamId)).items).toEqual(
			[]
		);
	});

	test("without a query: the people the officer knows, never the guild's own members (#1056)", async () => {
		const { guild, member, officer } = await crew();
		const free = await makeUser();
		for (const followee of [free, member]) {
			// biome-ignore lint/performance/noAwaitInLoops: follow order matters
			await FollowModel.create({
				followeeId: followee.id,
				followerId: officer.id,
			});
		}
		const listed = await search(officer, guild.tag);
		expect(listed.source).toBe("suggested");
		expect(listed.items[0]).toMatchObject({
			reason: "You follow them",
			status: "free",
			userId: free.id,
		});
		const ids = listed.items.map((i) => i.userId);
		expect(ids).not.toContain(member.id);
		expect(ids).not.toContain(officer.id);
	});
});
