// IP bans (#673): how long an address stays banned with a player's account,
// paging and searching through every ban on the staff page, which bans game servers
// get when there are more than they hold. Addresses are from the
// documentation ranges.
import { beforeAll, describe, expect, test } from "bun:test";
import { IP_BAN_LIMITS, type IpBanListResponse } from "@hype/contracts/ip-bans";
import {
	BanModel,
	GameEventModel,
	GameServerModel,
	IpBanModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { IPBANS_SECTION_MAX } from "@hype/game-contract";

import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { ipBanHash, ipBansSectionBody, purgeEndedIpBans } = await import(
	"../../services/game/server-admin/ip-bans"
);

const DAY_MS = 86_400_000;
const official = new mongoose.Types.ObjectId();

beforeAll(async () => {
	await Promise.all([IpBanModel.init(), GameServerModel.init()]);
	await GameServerModel.collection.insertOne({
		_id: official,
		name: "Test server",
		trust: "official",
	});
}, 60_000);

const json = async <T>(res: Response) => (await res.json()) as T;

const page = async (cursor?: string, q?: string, user = staff.admin) => {
	const query = new URLSearchParams({ status: "active" });
	if (cursor) {
		query.set("cursor", cursor);
	}
	if (q !== undefined) {
		query.set("q", q);
	}
	return json<IpBanListResponse>(
		await call("GET", `/api/admin/ip-bans?${query}`, { user })
	);
};
const idsOf = (list: IpBanListResponse) => list.items.map((r) => r.id);

let seq = 0;
/** Ban a player who just joined from `ip` with their address. */
async function banWithIp(ip: string, days: number) {
	seq += 1;
	const player = await makeUser("user");
	const steamId = String(player.steamId);
	await GameEventModel.collection.insertOne({
		eventId: `ip-ban-limit-${ip}`,
		installId: "ip-ban-limit",
		payload: { ip },
		receivedAt: new Date(),
		seq,
		serverId: official,
		status: "applied",
		steamId,
		type: "session.start",
	});
	const res = await call("POST", "/api/admin/ip-bans/player", {
		body: { expiresInDays: days, reason: "Ban evasion", steamId },
		user: staff.admin,
	});
	expect(res.status).toBe(200);
	const { banId, ipBanId } = await json<{ banId: string; ipBanId: string }>(
		res
	);
	const [ban, row] = await Promise.all([
		BanModel.findById(banId).lean(),
		IpBanModel.findById(ipBanId).lean(),
	]);
	const left = (row?.expiresAt?.getTime() ?? 0) - Date.now();
	return { ban, ipBanId, ipDays: Math.round(left / DAY_MS) };
}

/** `n` active rows straight in the collection, the newest first. */
function rows(n: number, at: number, row: (i: number) => object) {
	return IpBanModel.collection.insertMany(
		Array.from({ length: n }, (_, i) => ({
			createdAt: new Date(at - i * 60_000),
			reason: "test",
			...row(i),
		}))
	);
}

const docAddress = (i: number) =>
	i < 250 ? `198.51.100.${i + 1}` : `203.0.113.${i - 249}`;

describe("IP ban limits", () => {
	test("game servers get staff and the longest bans first when there are too many", async () => {
		const now = Date.now();
		const week = new Date(now + 7 * DAY_MS);
		await rows(IPBANS_SECTION_MAX, now, (i) => ({
			expiresAt: week,
			ip: docAddress(i),
			source: "stac",
		}));
		// Older than every StAC ban: newest first would cut it.
		await rows(1, now - 30 * DAY_MS, () => ({
			expiresAt: new Date(now + 300 * DAY_MS),
			ip: "192.0.2.99",
			source: "staff",
		}));
		const { hashes, salt } = await ipBansSectionBody({
			_id: official,
			capabilities: ["admin"],
		} as unknown as Parameters<typeof ipBansSectionBody>[0]);
		expect(Object.keys(hashes)).toHaveLength(IPBANS_SECTION_MAX);
		expect(hashes[ipBanHash(salt, "192.0.2.99")]).toBeNumber();
	});

	test("the staff page lists every IP ban, one page at a time", async () => {
		const total = await IpBanModel.countDocuments();
		expect(total).toBeGreaterThan(IP_BAN_LIMITS.maxRows);
		const first = await page();
		expect(first.items).toHaveLength(IP_BAN_LIMITS.maxRows);
		expect(first.nextCursor).toBeString();
		const second = await page(first.nextCursor ?? undefined);
		expect(second.nextCursor).toBeNull();
		const ids = [...first.items, ...second.items].map((r) => r.id);
		expect(new Set(ids).size).toBe(total);
		expect(
			(
				await call("GET", "/api/admin/ip-bans?cursor=nonsense", {
					user: staff.admin,
				})
			).status
		).toBe(400);
	});

	test("the search runs on the website over every IP ban, a page at a time", async () => {
		const now = Date.now();
		const until = new Date(now + 7 * DAY_MS);
		const reason = "Aimbot on Mannhattan";
		await rows(IP_BAN_LIMITS.maxRows + 2, now - 90 * DAY_MS, (i) => ({
			expiresAt: until,
			ip: `192.0.2.${(i % 250) + 1}`,
			reason,
			source: "stac",
		}));
		const first = await page(undefined, "  AIMBOT ");
		expect(first.items).toHaveLength(IP_BAN_LIMITS.maxRows);
		const second = await page(first.nextCursor ?? undefined, "aimbot");
		expect(second.nextCursor).toBeNull();
		const found = [...first.items, ...second.items];
		expect(new Set(found.map((r) => r.id)).size).toBe(
			IP_BAN_LIMITS.maxRows + 2
		);
		expect(found.every((r) => r.reason === reason)).toBe(true);

		const player = await makeUser("user", "Searchable Sniper");
		const issuer = await makeUser("mod", "Hammer Holder");
		const { insertedId } = await IpBanModel.collection.insertOne({
			bannedById: new mongoose.Types.ObjectId(issuer.id),
			createdAt: new Date(now),
			expiresAt: until,
			ip: "198.51.100.200",
			reason: "Evading",
			source: "staff",
			steamId: player.steamId,
		});
		const id = String(insertedId);
		expect(idsOf(await page(undefined, "searchable"))).toEqual([id]);
		expect(idsOf(await page(undefined, "hammer h"))).toEqual([id]);
		expect(idsOf(await page(undefined, player.steamId))).toEqual([id]);
		const byIp = await page(undefined, "198.51.100.200");
		expect(idsOf(byIp)).toContain(id);
		expect(byIp.items.every((r) => r.ip === "198.51.100.200")).toBe(true);
		// A mod sees no address, so cannot look one up either.
		expect(idsOf(await page(undefined, "198.51.100.200", staff.mod))).toEqual(
			[]
		);
		expect(idsOf(await page(undefined, "searchable", staff.mod))).toEqual([id]);
		const tooLong = await call(
			"GET",
			`/api/admin/ip-bans?q=${"x".repeat(65)}`,
			{
				user: staff.admin,
			}
		);
		expect(tooLong.status).toBe(400);
	});

	test("a name search finds the banned player and the issuer, however many others share the start of the name", async () => {
		// More players without an IP ban than one search used to read, all
		// before the banned player and the issuer in the name index.
		await ProfileModel.insertMany(
			Array.from({ length: 55 }, (_, i) => ({
				name: `Commonname ${String(i).padStart(2, "0")}`,
				steamId: String(76_561_198_700_000_000n + BigInt(i)),
				userId: new mongoose.Types.ObjectId(),
			}))
		);
		const issuer = await makeUser("mod", "Commonname Yan");
		const player = await makeUser("user", "Commonname Zed");
		const now = Date.now();
		const { insertedId } = await IpBanModel.collection.insertOne({
			bannedById: new mongoose.Types.ObjectId(issuer.id),
			createdAt: new Date(now),
			expiresAt: new Date(now + 7 * DAY_MS),
			ip: "198.51.100.201",
			reason: "Evading",
			source: "staff",
			steamId: player.steamId,
		});
		const id = String(insertedId);
		expect(idsOf(await page(undefined, "commonname"))).toEqual([id]);
		expect(idsOf(await page(undefined, "commonname y"))).toEqual([id]);
		expect(idsOf(await page(undefined, "commonname z"))).toEqual([id]);
		expect(idsOf(await page(undefined, "commonname 0"))).toEqual([]);
	});

	test("an address banned with a 10-year account ban ends after a year", async () => {
		const { ban, ipDays } = await banWithIp("192.0.2.70", 3650);
		expect(ipDays).toBe(IP_BAN_LIMITS.maxDays);
		expect(ban?.lengthSeconds).toBe(3650 * 86_400);
	});

	test("an address banned with a permanent account ban ends after a year and is then deleted", async () => {
		const { ban, ipBanId, ipDays } = await banWithIp("192.0.2.71", 0);
		expect(ban?.permanent).toBe(true);
		expect(ipDays).toBe(IP_BAN_LIMITS.maxDays);
		const later = (days: number) => new Date(Date.now() + days * DAY_MS);
		await purgeEndedIpBans(later(IP_BAN_LIMITS.maxDays + 29));
		expect(await IpBanModel.exists({ _id: ipBanId })).not.toBeNull();
		await purgeEndedIpBans(later(IP_BAN_LIMITS.maxDays + 31));
		expect(await IpBanModel.exists({ _id: ipBanId })).toBeNull();
		expect(
			(await BanModel.findById(ban?._id).lean())?.revokedAt
		).toBeUndefined();
	});
});
