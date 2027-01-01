// HTTP tests for the guild abuse rules the owner asked for before launch
// (9 Dec): look-alike tags and names, transfers to yourself, invite spam
// (dedupe, decline cooldown, caps, sliding windows), join request spam, and
// the one-off backfill of the look-alike keys.
import { describe, expect, test } from "bun:test";

import {
	GUILD_INVITE_WINDOW_MINUTES,
	GUILD_INVITES_PER_GUILD,
	GUILD_INVITES_PER_INVITER,
	GUILD_MAX_INVITES_PER_PLAYER,
	GUILD_MAX_OPEN_REQUESTS,
} from "@hype/contracts/guilds-limits";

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

const { backfillGuildKeys } = await import("../services/guilds/keys-backfill");
const { setBlock } = await import("../services/social/blocks");

const {
	BlockModel,
	GuildInviteLogModel,
	GuildModel,
	GuildPendingModel,
	mongoose,
	NotificationModel,
} = db;

registerGuildTestDb();

const MINUTE = 60_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);

const invite = (tag: string, by: TestUser, player: TestUser) =>
	call("POST", `/${tag}/invites`, by, { body: { steamId: player.steamId } });

/** `count` "sent" invite log rows, written straight to the collection. */
async function seedSent(
	count: number,
	{ byId, guildId }: { byId?: string; guildId?: string },
	ageMinutes: number
) {
	const createdAt = new Date(Date.now() - ageMinutes * MINUTE);
	await GuildInviteLogModel.collection.insertMany(
		Array.from({ length: count }, () => ({
			byId: byId ? oid(byId) : new mongoose.Types.ObjectId(),
			createdAt,
			expiresAt: new Date(Date.now() + 10 * MINUTE),
			guildId: guildId ? oid(guildId) : new mongoose.Types.ObjectId(),
			kind: "sent",
			updatedAt: createdAt,
			userId: new mongoose.Types.ObjectId(),
		}))
	);
}

const newGuild = (owner: TestUser, tag: string, name: string) =>
	call("POST", "/", owner, {
		body: { color: "#3b82f6", emblem: "shield", name, tag },
	});

describe("look-alike tags and names", () => {
	test("a tag or name that reads like a taken one is refused", async () => {
		await createGuild(await makeUser(), { name: "Night Owls", tag: "TOP" });
		for (const tag of ["T0P", "top", "ＴＯＰ", "T​OP"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, in order
			const res = await newGuild(await makeUser(), tag, "Fresh Name");
			expect([tag, res.status, await errorCode(res)]).toEqual([
				tag,
				409,
				"GUILD_TAG_TAKEN",
			]);
		}
		for (const name of [
			"Night 0wls",
			"N1ght Owls",
			"NIGHT OWLS",
			"Nlght Owls",
			"Night​ Owls",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, in order
			const res = await newGuild(await makeUser(), "FRSH", name);
			expect([name, res.status, await errorCode(res)]).toEqual([
				name,
				409,
				"GUILD_NAME_TAKEN",
			]);
		}
		expect(await GuildModel.countDocuments({ tag: "FRSH" })).toBe(0);
	});

	test("stores the look-alike keys; the unique index backs the check", async () => {
		const guild = await createGuild(await makeUser(), {
			name: "Modern Wolves",
			tag: "BL1ND",
		});
		const doc = await GuildModel.findById(guild.id).lean<{
			nameLookKey: string;
			tagLookKey: string;
		}>();
		expect(doc).toMatchObject({
			nameLookKey: "modem woives",
			tagLookKey: "biind",
		});
		const res = await newGuild(await makeUser(), "ZZZ", "Modem VVolves");
		expect(await errorCode(res)).toBe("GUILD_NAME_TAKEN");
	});

	test("invisible-only tags and names are refused", async () => {
		const owner = await makeUser();
		const blankTag = await newGuild(owner, "​​​", "Real Name");
		expect(blankTag.status).toBe(400);
		const blankName = await newGuild(owner, "REAL", "ㅤㅤㅤ");
		expect(blankName.status).toBe(400);
		const reserved = await newGuild(owner, "M0D", "Real Name");
		expect(reserved.status).toBe(400);
	});

	test("staff rename refuses a look-alike of another guild, not of itself", async () => {
		await createGuild(await makeUser(), { name: "Glass Cannon", tag: "GLAS" });
		const guild = await createGuild(await makeUser(), {
			name: "Iron Sides",
			tag: "IRON",
		});
		const mod = await makeUser({ role: "mod" });
		const rename = (body: Record<string, string>) =>
			call("PATCH", `/admin/${guild.id}`, mod, {
				body: { reason: "test", ...body },
			});
		expect(await errorCode(await rename({ tag: "GLA5" }))).toBe(
			"GUILD_TAG_TAKEN"
		);
		expect(await errorCode(await rename({ name: "G1ass Cannon" }))).toBe(
			"GUILD_NAME_TAKEN"
		);
		const own = await rename({ name: "lron Sides", tag: "IR0N" });
		expect(own.status).toBe(200);
		const doc = await GuildModel.findById(guild.id).lean<{
			tag: string;
			tagLookKey: string;
		}>();
		expect(doc).toMatchObject({ tag: "IR0N", tagLookKey: "iron" });
	});
});

describe("transfers to yourself", () => {
	test("the owner cannot hand the guild to themselves, in any id spelling", async () => {
		const { guild, officer, owner } = await crew();
		for (const userId of [owner.id, owner.id.toUpperCase()]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, in order
			const res = await call("POST", `/${guild.tag}/transfer`, owner, {
				body: { userId },
			});
			expect([userId, res.status, await errorCode(res)]).toEqual([
				userId,
				400,
				"ALREADY_OWNER",
			]);
		}
		expect(await rankOf(owner)).toBe("owner");
		expect(await rankOf(officer)).toBe("officer");
		const doc = await GuildModel.findById(guild.id).lean<{
			ownerId: unknown;
		}>();
		expect(String(doc?.ownerId)).toBe(owner.id);
	});
});

describe("invite spam", () => {
	test("no invite to a player who blocked the sender; another officer may", async () => {
		const { guild, officer, owner } = await crew();
		const player = await makeUser();
		await BlockModel.create({
			blockedId: oid(officer.id),
			blockerId: oid(player.id),
		});
		const refused = await invite(guild.tag, officer, player);
		expect([refused.status, await errorCode(refused)]).toEqual([
			403,
			"BLOCKED",
		]);
		expect(
			await NotificationModel.countDocuments({ recipientId: player.id })
		).toBe(0);
		expect((await invite(guild.tag, owner, player)).status).toBe(200);
	});

	test("a block ends the invite between the two, not other invites (#4423)", async () => {
		const { guild, officer, owner } = await crew();
		const first = await makeUser();
		const second = await makeUser();
		const third = await makeUser();
		await invite(guild.tag, officer, first);
		await invite(guild.tag, officer, second);
		await invite(guild.tag, owner, third);
		await setBlock(oid(first.id), officer.steamId, true);
		await setBlock(oid(officer.id), second.steamId, true);
		await setBlock(oid(third.id), officer.steamId, true);
		const open = await GuildPendingModel.find({
			guildId: oid(guild.id),
			kind: "invite",
		}).lean();
		expect(open.map((row) => String(row.userId))).toEqual([third.id]);
	});

	test("a join request is not told to an officer who blocked the player (#4426)", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "request" });
		const officer = await makeUser();
		await db.GuildMemberModel.create({
			guildId: oid(guild.id),
			rank: "officer",
			steamId: officer.steamId,
			userId: oid(officer.id),
		});
		const player = await makeUser();
		await BlockModel.create({
			blockedId: oid(player.id),
			blockerId: oid(officer.id),
		});
		expect((await call("POST", `/${guild.tag}/join`, player)).status).toBe(200);
		const told = await NotificationModel.find({ type: "guild.request" }).lean();
		expect(told.map((n) => String(n.recipientId))).toEqual([owner.id]);
	});

	test("an identical open invite is not sent twice", async () => {
		const { guild, officer, owner } = await crew();
		const player = await makeUser();
		for (const by of [owner, owner, officer]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, in order
			const res = await invite(guild.tag, by, player);
			expect(await res.json()).toEqual({ status: "invited" });
		}
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.id,
				type: "guild.invite",
			})
		).toBe(1);
		expect(
			await GuildPendingModel.countDocuments({ userId: oid(player.id) })
		).toBe(1);
		expect(
			await GuildInviteLogModel.countDocuments({
				guildId: oid(guild.id),
				kind: "sent",
			})
		).toBe(1);
	});

	test("after a decline the guild waits out the cooldown", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "invite" });
		const player = await makeUser();
		expect((await invite(guild.tag, owner, player)).status).toBe(200);
		expect((await call("DELETE", `/${guild.tag}/pending`, player)).status).toBe(
			200
		);
		const again = await invite(guild.tag, owner, player);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("GUILD_INVITE_COOLDOWN");

		// Other guilds are not held back by it.
		const otherOwner = await makeUser();
		const other = await createGuild(otherOwner, { joinMode: "invite" });
		const elsewhere = await invite(other.tag, otherOwner, player);
		expect(await elsewhere.json()).toEqual({ status: "invited" });
		// A withdrawn join request is not a declined invite.
		const asker = await makeUser();
		const open = await createGuild(await makeUser(), { joinMode: "request" });
		await call("POST", `/${open.tag}/join`, asker);
		await call("DELETE", `/${open.tag}/pending`, asker);
		expect(
			await GuildInviteLogModel.countDocuments({
				kind: "declined",
				userId: oid(asker.id),
			})
		).toBe(0);

		// Once the cooldown is over the guild may invite again.
		await GuildInviteLogModel.collection.updateMany(
			{ guildId: oid(guild.id), kind: "declined" },
			{ $set: { expiresAt: new Date(Date.now() - MINUTE) } }
		);
		expect(await (await invite(guild.tag, owner, player)).json()).toEqual({
			status: "invited",
		});
	});

	test("a player holds at most the per-player cap of open invites", async () => {
		const player = await makeUser();
		for (let i = 0; i < GUILD_MAX_INVITES_PER_PLAYER; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, in order
			const owner = await makeUser();
			const guild = await createGuild(owner);
			expect((await invite(guild.tag, owner, player)).status).toBe(200);
		}
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const res = await invite(guild.tag, owner, player);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("PLAYER_INVITE_LIMIT");
	});

	test("per-inviter sliding window", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		// Invites sent through other guilds in the window count too.
		await seedSent(GUILD_INVITES_PER_INVITER, { byId: owner.id }, 30);
		const res = await invite(guild.tag, owner, await makeUser());
		expect(res.status).toBe(429);
		expect(await errorCode(res)).toBe("GUILD_INVITE_RATE_LIMITED");

		// The window slides: once those invites are older than it, room again.
		await GuildInviteLogModel.collection.updateMany(
			{ byId: oid(owner.id) },
			{
				$set: {
					createdAt: new Date(
						Date.now() - (GUILD_INVITE_WINDOW_MINUTES + 1) * MINUTE
					),
				},
			}
		);
		expect((await invite(guild.tag, owner, await makeUser())).status).toBe(200);
	});

	test("per-guild sliding window over all its officers", async () => {
		const { guild, officer } = await crew();
		await seedSent(GUILD_INVITES_PER_GUILD - 1, { guildId: guild.id }, 5);
		expect((await invite(guild.tag, officer, await makeUser())).status).toBe(
			200
		);
		const res = await invite(guild.tag, officer, await makeUser());
		expect(res.status).toBe(429);
		expect(await errorCode(res)).toBe("GUILD_INVITE_RATE_LIMITED");
		expect(
			await GuildInviteLogModel.countDocuments({
				guildId: oid(guild.id),
				kind: "sent",
			})
		).toBe(GUILD_INVITES_PER_GUILD);
	});
});

describe("join request spam", () => {
	const join = (tag: string, player: TestUser) =>
		call("POST", `/${tag}/join`, player);
	const requestNotes = (recipient: TestUser) =>
		NotificationModel.countDocuments({
			recipientId: recipient.id,
			type: "guild.request",
		});

	test("asking, withdrawing and asking again notifies the owner once", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "request" });
		const player = await makeUser();
		for (let i = 0; i < 4; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, in order
			const res = await join(guild.tag, player);
			expect(await res.json()).toEqual({ status: "requested" });
			const drop = await call("DELETE", `/${guild.tag}/pending`, player);
			expect(drop.status).toBe(200);
		}
		expect(await requestNotes(owner)).toBe(1);

		// Same after an officer's decline; the request is still on the list.
		expect((await join(guild.tag, player)).status).toBe(200);
		const decline = await call(
			"POST",
			`/${guild.tag}/requests/${player.id}/decline`,
			owner
		);
		expect(decline.status).toBe(200);
		expect((await join(guild.tag, player)).status).toBe(200);
		expect(await requestNotes(owner)).toBe(1);
		expect(
			await GuildPendingModel.countDocuments({
				guildId: oid(guild.id),
				kind: "request",
				userId: oid(player.id),
			})
		).toBe(1);

		// Another player, and another guild, are announced on their own.
		expect((await join(guild.tag, await makeUser())).status).toBe(200);
		expect(await requestNotes(owner)).toBe(2);
		const otherOwner = await makeUser();
		const other = await createGuild(otherOwner, { joinMode: "request" });
		expect((await join(other.tag, player)).status).toBe(200);
		expect(await requestNotes(otherOwner)).toBe(1);
	});

	test("two requests at once do not pass the limit of open ones", async () => {
		const player = await makeUser();
		const expiresAt = new Date(Date.now() + 86_400_000);
		await GuildPendingModel.insertMany(
			Array.from({ length: GUILD_MAX_OPEN_REQUESTS - 1 }, () => ({
				expiresAt,
				guildId: new mongoose.Types.ObjectId(),
				kind: "request",
				steamId: player.steamId,
				userId: player.id,
			}))
		);
		const owners = [await makeUser(), await makeUser()];
		const two = await Promise.all(
			owners.map((owner) => createGuild(owner, { joinMode: "request" }))
		);
		const answers = await Promise.all(
			two.map(({ tag }) => call("POST", `/${tag}/join`, player))
		);
		expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
	});

	test("once the pause is over a new request is announced again", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner, { joinMode: "request" });
		const player = await makeUser();
		await join(guild.tag, player);
		await call("DELETE", `/${guild.tag}/pending`, player);
		await GuildInviteLogModel.collection.updateMany(
			{ guildId: oid(guild.id), kind: "requested" },
			{ $set: { expiresAt: new Date(Date.now() - MINUTE) } }
		);
		await join(guild.tag, player);
		expect(await requestNotes(owner)).toBe(2);
	});
});

describe("look-alike key backfill", () => {
	test("fills missing keys, the older guild keeps a clashing key, idempotent", async () => {
		const a = await createGuild(await makeUser(), {
			name: "Backfill One",
			tag: "QOQ",
		});
		const b = await createGuild(await makeUser(), {
			name: "Backfill Two",
			tag: "QXQ",
		});
		const ids = [oid(a.id), oid(b.id)];
		// As created before the keys existed, with a look-alike pair of tags.
		await GuildModel.collection.updateMany(
			{ _id: { $in: ids } },
			{ $unset: { nameLookKey: 1, tagLookKey: 1 } }
		);
		await GuildModel.collection.updateOne(
			{ _id: ids[1] },
			{ $set: { tag: "Q0Q" } }
		);
		const keysOf = async () =>
			(
				await GuildModel.find(
					{ _id: { $in: ids } },
					"tag tagLookKey nameLookKey"
				)
					.sort({ createdAt: 1 })
					.lean<{ nameLookKey?: string; tag: string; tagLookKey?: string }[]>()
			).map(({ nameLookKey, tag, tagLookKey }) => ({
				nameLookKey,
				tag,
				tagLookKey,
			}));

		const dry = await backfillGuildKeys({ write: false });
		expect(dry.clashes).toEqual([{ field: "tag", tag: "Q0Q", with: "QOQ" }]);
		expect(dry.updated).toBe(2);
		expect(
			(await keysOf()).every((g) => !(g.tagLookKey || g.nameLookKey))
		).toBe(true);

		const written = await backfillGuildKeys({ write: true });
		expect(written.updated).toBe(2);
		expect(await keysOf()).toEqual([
			{ nameLookKey: "backfiii one", tag: "QOQ", tagLookKey: "qoq" },
			{ nameLookKey: "backfiii two", tag: "Q0Q", tagLookKey: undefined },
		]);

		const again = await backfillGuildKeys({ write: true });
		expect(again.updated).toBe(0);
		expect(again.unchanged).toBe(again.scanned);
		expect(again.clashes).toHaveLength(1);
	});
});
