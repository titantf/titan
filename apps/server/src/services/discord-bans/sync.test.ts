// The Discord ban sync against the database (#1361): each direction, what a
// ban appeal's decision does to Discord, bad answers of Discord, and the caps
// per run. Discord is a fake in memory: nothing leaves the test.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { AccountModel, BanModel, mongoose, ServerLogModel, UserModel } =
	await import("@hype/db");
const { withTransaction } = await import("@hype/db/lib/tx");
await import("../../services");
const { liftActiveBans, shortenActiveBans } = await import("../admin/ban-lift");
const { SITE_PREFIX } = await import("./plan");
const { syncDiscordBans } = await import("./sync");

const GUILD = "200000000000000001";
const OTHER_BAN = "900000000000000000";
const MINUTE = 60_000;
const DAY = 86_400_000;
const BANS_PATH_RE = /\/bans\/(\d+)$/;

const reply = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status });

/** A Discord server in memory: its bans, and the writes it received. */
function fakeServer() {
	const bans = new Map([[OTHER_BAN, "spam"]]);
	const writes: string[] = [];
	/** Set: what the ban list answers instead of the bans. */
	const list: { answer: (() => Response) | null } = { answer: null };
	const one = (method: string, id: string, reason: string) => {
		if (method === "GET") {
			return bans.has(id)
				? reply({ reason: bans.get(id), user: { id } })
				: reply({ code: 10_026, message: "Unknown Ban" }, 404);
		}
		writes.push(`${method} ${id}`);
		if (method === "PUT") {
			bans.set(id, reason);
		} else {
			bans.delete(id);
		}
		return new Response(null, { status: 204 });
	};
	const fetchImpl = (url: string, init: RequestInit) => {
		const { pathname } = new URL(url);
		const id = BANS_PATH_RE.exec(pathname)?.[1];
		if (id) {
			const headers = init.headers as Record<string, string | undefined>;
			const reason = decodeURIComponent(headers["x-audit-log-reason"] ?? "");
			return Promise.resolve(one(String(init.method), id, reason));
		}
		if (pathname.endsWith("/audit-logs")) {
			return Promise.resolve(reply({ audit_log_entries: [] }));
		}
		return Promise.resolve(
			list.answer?.() ??
				reply(
					[...bans].map(([userId, reason]) => ({
						reason,
						user: { id: userId },
					}))
				)
		);
	};
	const config = { fetch: fetchImpl, guildId: GUILD, token: "bot.token-1" };
	const sync = (
		now = new Date(),
		caps: { maxDiscordWrites?: number; maxSiteWrites?: number } = {}
	) => syncDiscordBans({ config, now, write: true, ...caps });
	return { bans, list, sync, writes };
}

let seq = 0;

/** A player with one Discord account linked. */
async function linkedPlayer() {
	seq += 1;
	const steamId = String(76_561_198_460_000_000n + BigInt(seq));
	const discordId = String(300_000_000_000_000_000n + BigInt(seq));
	const userId = new mongoose.Types.ObjectId();
	await UserModel.create({
		_id: userId,
		email: `${steamId}@steam.invalid`,
		name: `Player ${seq}`,
		steamId,
	});
	await AccountModel.create({
		accountId: discordId,
		providerId: "discord",
		userId,
	});
	return { discordId, steamId, target: { id: userId, steamId } };
}

type Player = Awaited<ReturnType<typeof linkedPlayer>>;

const siteBan = (
	player: Player,
	over: { expiresAt?: Date; servers?: string[] } = {}
) =>
	BanModel.create({
		permanent: !over.expiresAt,
		reason: "Aimbot",
		steamId: player.steamId,
		userId: player.target.id,
		...over,
	});

const bansOf = (player: Player) =>
	BanModel.find({ steamId: player.steamId }).lean();

const isBanned = async (player: Player) =>
	(await UserModel.findById(player.target.id).lean())?.banned === true;

/** What accepting an appeal does to the bans (../admin/ban-lift.ts). */
const lift = (player: Player, now: Date) =>
	withTransaction((session) =>
		liftActiveBans({ revokedById: null, target: player.target }, now, session)
	);

/** What shortening a ban on appeal does to the bans. */
const shorten = (player: Player, endsAt: Date, now: Date) =>
	withTransaction((session) =>
		shortenActiveBans({ endsAt, target: player.target }, now, session)
	);

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);
beforeEach(async () => {
	await Promise.all([BanModel.deleteMany({}), AccountModel.deleteMany({})]);
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("site to Discord", () => {
	test("a global ban goes to Discord once; one for some servers does not", async () => {
		const discord = fakeServer();
		const [player, scoped] = [await linkedPlayer(), await linkedPlayer()];
		await siteBan(player);
		await siteBan(scoped, { servers: ["tag:mvm"] });
		await discord.sync();
		await discord.sync();
		expect(discord.writes).toEqual([`PUT ${player.discordId}`]);
		expect(discord.bans.get(player.discordId)).toBe(`${SITE_PREFIX}Aimbot`);
		expect(await bansOf(player)).toHaveLength(1);
	});

	test("a ban lifted on appeal is lifted on Discord, and noted", async () => {
		const discord = fakeServer();
		const player = await linkedPlayer();
		await siteBan(player);
		await discord.sync();
		await lift(player, new Date());
		await discord.sync();
		await discord.sync();
		expect(discord.writes).toEqual([
			`PUT ${player.discordId}`,
			`DELETE ${player.discordId}`,
		]);
		const [ban] = await bansOf(player);
		expect(ban?.discordLiftedAt).toBeInstanceOf(Date);
	});

	test("a ban shortened on appeal ends on Discord at its new end", async () => {
		const discord = fakeServer();
		const player = await linkedPlayer();
		const now = new Date();
		await siteBan(player);
		await discord.sync(now);
		await shorten(player, new Date(now.getTime() + DAY), now);
		await discord.sync(new Date(now.getTime() + DAY - MINUTE));
		expect(discord.bans.has(player.discordId)).toBe(true);
		await discord.sync(new Date(now.getTime() + DAY + MINUTE));
		expect(discord.bans.has(player.discordId)).toBe(false);
	});

	test("a second linked account is banned too, and both are freed", async () => {
		const discord = fakeServer();
		const player = await linkedPlayer();
		await siteBan(player);
		await discord.sync();
		const second = "310000000000000001";
		await AccountModel.updateOne(
			{ accountId: player.discordId },
			{ $set: { accountId: second } }
		);
		await discord.sync();
		await discord.sync();
		expect(discord.bans.has(player.discordId)).toBe(true);
		expect(discord.bans.has(second)).toBe(true);
		await lift(player, new Date());
		await discord.sync();
		expect([...discord.bans.keys()]).toEqual([OTHER_BAN]);
	});
});

describe("Discord to site", () => {
	test("a Discord ban bans on the site; the unban lifts only that ban", async () => {
		const discord = fakeServer();
		const player = await linkedPlayer();
		const own = await siteBan(player, { servers: ["tag:mvm"] });
		discord.bans.set(player.discordId, "raiding");
		await discord.sync();
		await discord.sync();
		expect(await isBanned(player)).toBe(true);
		expect(await bansOf(player)).toHaveLength(2);
		discord.bans.delete(player.discordId);
		await discord.sync();
		expect(await isBanned(player)).toBe(false);
		const rows = await bansOf(player);
		const left = rows.filter((r) => !r.revokedAt).map((r) => String(r._id));
		expect(left).toEqual([String(own._id)]);
		expect(discord.writes).toEqual([]);
	});

	test("the staff log has one line for the ban and one for the unban", async () => {
		const discord = fakeServer();
		const player = await linkedPlayer();
		const lines = async () =>
			(
				await ServerLogModel.find({
					hostname: "Discord",
					message: { $regex: player.steamId },
				})
					.sort({ _id: 1 })
					.lean()
			).map((row) => ({ by: row.name, text: row.message }));
		const banned = {
			by: "Discord ban sync",
			text: expect.stringContaining(
				"permanently (Discord: raiding) [Discord ban]"
			),
		};
		discord.bans.set(player.discordId, "raiding");
		await discord.sync();
		await discord.sync();
		expect(await lines()).toEqual([banned]);
		discord.bans.delete(player.discordId);
		await discord.sync();
		await discord.sync();
		expect(await lines()).toEqual([
			banned,
			{
				by: "Discord ban sync",
				text: expect.stringContaining("[Discord unban]"),
			},
		]);
	});

	test("lifting or shortening it on appeal reaches Discord", async () => {
		const discord = fakeServer();
		const [lifted, shortened] = [await linkedPlayer(), await linkedPlayer()];
		discord.bans.set(lifted.discordId, "raiding");
		discord.bans.set(shortened.discordId, "raiding");
		const now = new Date();
		await discord.sync(now);
		await lift(lifted, now);
		await shorten(shortened, new Date(now.getTime() + DAY), now);
		await discord.sync(now);
		expect(discord.writes).toEqual([`DELETE ${lifted.discordId}`]);
		await discord.sync(new Date(now.getTime() + DAY + MINUTE));
		expect([...discord.bans.keys()]).toEqual([OTHER_BAN]);
		expect(await bansOf(lifted)).toHaveLength(1);
		expect(await bansOf(shortened)).toHaveLength(1);
	});

	test("a failed, empty or cut ban list lifts nothing", async () => {
		const discord = fakeServer();
		const player = await linkedPlayer();
		discord.bans.set(player.discordId, "raiding");
		await discord.sync();
		discord.list.answer = () => reply({ message: "Server Error" }, 500);
		await expect(discord.sync()).rejects.toThrow("Discord ban list");
		discord.list.answer = () => reply([]);
		await discord.sync();
		expect(await isBanned(player)).toBe(true);
		// The list leaves the account out, but Discord still bans it.
		discord.list.answer = () =>
			reply([{ reason: "spam", user: { id: OTHER_BAN } }]);
		const cut = await discord.sync();
		expect(cut.failed).toBe(1);
		expect(await isBanned(player)).toBe(true);
	});
});

describe("caps per run", () => {
	test("each side changes at most its cap, the rest waits", async () => {
		const discord = fakeServer();
		const players = await Promise.all(
			Array.from({ length: 6 }, () => linkedPlayer())
		);
		const [toDiscord, toSite] = [players.slice(0, 3), players.slice(3)];
		await Promise.all(toDiscord.map((p) => siteBan(p)));
		for (const p of toSite) {
			discord.bans.set(p.discordId, "raiding");
		}
		const caps = { maxDiscordWrites: 2, maxSiteWrites: 2 };
		const first = await discord.sync(new Date(), caps);
		expect(first.done["discord-ban"]).toBe(2);
		expect(first.done["site-ban"]).toBe(2);
		expect(first.deferred).toBe(2);
		const second = await discord.sync(new Date(), caps);
		expect(second.done["discord-ban"]).toBe(1);
		expect(second.done["site-ban"]).toBe(1);
		expect(second.deferred).toBe(0);
	});
});
