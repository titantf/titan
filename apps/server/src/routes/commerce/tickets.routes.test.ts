// Reward tickets end to end: staff approvals grant once per report or
// workshop item, reversals claw back (never below 0, shortfall recorded),
// redeeming buys Titan+ only (never gems or credits) and spends atomically,
// and only staff approve, grant or change the settings.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	IdempotencyRecordModel,
	mongoose,
	NotificationModel,
	PLUS_LIFETIME,
	ProfileModel,
	RewardTicketEntryModel,
	RewardTicketGrantModel,
	RewardTicketSettingsModel,
	RewardTicketWalletModel,
	ServerLogModel,
	SupportTicketModel,
	UserModel,
	WorkshopSubmissionModel,
} = await import("@hype/db");
const { routeHarness } = await import("../../testing/route-harness");
const { createTestClient } = await import("../../testing/test-client");

const { app, makeUser, origin } = await routeHarness();
const call = createTestClient(app, { origin });

type Player = Awaited<ReturnType<typeof makeUser>>;
let player: Player;
let other: Player;
let mod: Player;
let admin: Player;
let seq = 9000;
const REMOVED_LOG = /removed .* reward tickets/;

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const json = async <T>(res: Response) => (await res.json()) as T;
const codeOf = async (res: Response) =>
	(await json<{ error: { code: string } }>(res)).error.code;
const balanceOf = async (user: Player) =>
	(await RewardTicketWalletModel.findOne({ userId: oid(user.id) }).lean())
		?.balance ?? 0;

async function reportTicket(by: Player, refType: "bug" | "player" = "player") {
	seq += 1;
	await SupportTicketModel.create({
		category: refType === "bug" ? "Bug Report" : "Player Report",
		number: seq,
		ref: { id: "x", type: refType },
		subject: "Report",
		userId: oid(by.id),
	});
	return seq;
}
const approve = (n: number, user: Player, key?: string) =>
	call("POST", `/api/support/admin/tickets/${n}/report/approve`, {
		body: {},
		key,
		user,
	});
const reverse = (n: number, user: Player) =>
	call("POST", `/api/support/admin/tickets/${n}/report/reverse`, {
		body: { reason: "approved by mistake" },
		user,
	});
const redeem = (user: Player, body = { cost: 10, days: 7 }, key?: string) =>
	call("POST", "/api/commerce/tickets/redeem", { body, key, user });
const adjust = (user: Player, target: Player, delta: number) =>
	call("POST", `/api/admin/tickets/users/${target.id}/adjust`, {
		body: { delta, reason: "test adjustment" },
		user,
	});

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			UserModel,
			ProfileModel,
			IdempotencyRecordModel,
			ServerLogModel,
			NotificationModel,
			SupportTicketModel,
			WorkshopSubmissionModel,
			RewardTicketWalletModel,
			RewardTicketEntryModel,
			RewardTicketGrantModel,
			RewardTicketSettingsModel,
		].map((m) => m.init())
	);
	player = await makeUser("tickets-player");
	other = await makeUser("tickets-other");
	mod = await makeUser("tickets-mod", "mod");
	admin = await makeUser("tickets-admin", "admin");
	await ProfileModel.updateOne(
		{ userId: oid(player.id) },
		{ $set: { credits: 500, gems: 1000 } }
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("earning on approved reports", () => {
	test("a signed-out player and a player cannot approve (401/403)", async () => {
		const n = await reportTicket(player);
		expect(
			(
				await call("POST", `/api/support/admin/tickets/${n}/report/approve`, {
					body: {},
				})
			).status
		).toBe(401);
		expect((await approve(n, other)).status).toBe(403);
		expect(await balanceOf(player)).toBe(0);
	});

	test("approving grants the default 1 ticket once, re-approving never double-grants", async () => {
		const n = await reportTicket(player);
		const res = await approve(n, mod);
		expect(res.status).toBe(200);
		const body = await json<{ approved: boolean; tickets: number }>(res);
		expect(body).toMatchObject({ approved: true, tickets: 1 });
		expect(await balanceOf(player)).toBe(1);
		const again = await approve(n, admin);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_APPROVED");
		// The same request replayed (same Idempotency-Key) is a replay, not a grant.
		const n2 = await reportTicket(player, "bug");
		const replayKey = crypto.randomUUID();
		await approve(n2, mod, replayKey);
		await approve(n2, mod, replayKey);
		expect(await balanceOf(player)).toBe(2);
		expect(
			await RewardTicketEntryModel.countDocuments({
				reason: "report.approved",
				userId: oid(player.id),
			})
		).toBe(2);
	});

	test("a legacy bug ticket without a ref counts as a report", async () => {
		const author = await makeUser("tickets-legacy-bug");
		seq += 1;
		await SupportTicketModel.create({
			category: "Server Bug",
			number: seq,
			subject: "Server crash",
			userId: oid(author.id),
		});
		const res = await approve(seq, mod);
		expect(res.status).toBe(200);
		expect(await balanceOf(author)).toBe(1);
	});

	test("staff cannot approve their own report", async () => {
		const n = await reportTicket(mod);
		const res = await approve(n, mod);
		expect(res.status).toBe(403);
		expect(await balanceOf(mod)).toBe(0);
	});

	test("reversing claws the tickets back; approving again grants again", async () => {
		const n = await reportTicket(other);
		await approve(n, mod);
		expect(await balanceOf(other)).toBe(1);
		const res = await reverse(n, mod);
		expect(res.status).toBe(200);
		expect(await json<{ tickets: number }>(res)).toMatchObject({ tickets: 1 });
		expect(await balanceOf(other)).toBe(0);
		expect((await reverse(n, mod)).status).toBe(409);
		await approve(n, mod);
		expect(await balanceOf(other)).toBe(1);
	});

	test("a clawback never takes the balance below 0 and records the shortfall", async () => {
		const target = await makeUser("tickets-spent");
		const n = await reportTicket(target);
		await approve(n, mod);
		await RewardTicketWalletModel.updateOne(
			{ userId: oid(target.id) },
			{ $set: { balance: 0 } }
		);
		await reverse(n, mod);
		expect(await balanceOf(target)).toBe(0);
		const last = await RewardTicketEntryModel.findOne({
			reason: "report.reversed",
			userId: oid(target.id),
		}).lean();
		expect(last).toMatchObject({ balanceAfter: 0, delta: 0, shortfall: 1 });
	});
});

describe("earning on accepted workshop items", () => {
	test("accepting grants 3 tickets once; a mod closing it claws them back", async () => {
		const doc = await WorkshopSubmissionModel.create({
			title: "Hat",
			type: "Item",
			userId: oid(other.id),
		});
		const before = await balanceOf(other);
		const path = `/api/workshop/submissions/${doc._id}`;
		const res = await call("POST", `${path}/accept`, { body: {}, user: mod });
		expect(res.status).toBe(200);
		expect(await json<{ tickets: number }>(res)).toMatchObject({ tickets: 3 });
		await call("POST", `${path}/accept`, { body: {}, user: mod });
		expect(await balanceOf(other)).toBe(before + 3);
		const closed = await call("POST", `${path}/close`, {
			body: { reason: "Duplicate of another item" },
			user: mod,
		});
		expect(closed.status).toBe(200);
		expect(await balanceOf(other)).toBe(before);
	});

	test("a player cannot accept workshop items", async () => {
		const doc = await WorkshopSubmissionModel.create({
			title: "Hat 2",
			type: "Item",
			userId: oid(other.id),
		});
		const res = await call(
			"POST",
			`/api/workshop/submissions/${doc._id}/accept`,
			{ body: {}, user: player }
		);
		expect(res.status).toBe(403);
	});
});

describe("redeeming for Titan+", () => {
	test("short of tickets: 409 INSUFFICIENT_TICKETS and nothing changes", async () => {
		const res = await redeem(player);
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("INSUFFICIENT_TICKETS");
	});

	test("10 tickets buy 7 days of Titan+, never gems or credits", async () => {
		await adjust(admin, player, 18);
		expect(await balanceOf(player)).toBe(20);
		const res = await redeem(player);
		expect(res.status).toBe(200);
		const body = await json<{ balance: number; plusUntil: string }>(res);
		expect(body.balance).toBe(10);
		const profile = await ProfileModel.findOne({
			userId: oid(player.id),
		}).lean<{
			credits?: number;
			gems?: number;
			plusUntil?: Date;
		}>();
		expect(profile?.gems).toBe(1000);
		expect(profile?.credits).toBe(500);
		const days =
			((profile?.plusUntil?.getTime() ?? 0) - Date.now()) / 86_400_000;
		expect(days).toBeGreaterThan(6.9);
		expect(days).toBeLessThan(7.1);
	});

	test("double-click: concurrent redemptions never spend more than the balance", async () => {
		expect(await balanceOf(player)).toBe(10);
		const results = await Promise.all([redeem(player), redeem(player)]);
		const ok = results.filter((r) => r.status === 200).length;
		expect(ok).toBe(1);
		expect(await balanceOf(player)).toBe(0);
		const spent = await RewardTicketEntryModel.countDocuments({
			reason: "redeem.plus",
			userId: oid(player.id),
		});
		expect(spent).toBe(2);
	});

	test("the same request replayed spends once", async () => {
		await adjust(admin, player, 10);
		const key = crypto.randomUUID();
		const [a, b] = [
			await redeem(player, undefined, key),
			await redeem(player, undefined, key),
		];
		expect(a.status).toBe(200);
		expect(b.status).toBe(200);
		expect(await balanceOf(player)).toBe(0);
	});

	test("lifetime Titan+ is refused, never charged", async () => {
		const lifer = await makeUser("tickets-lifetime");
		await ProfileModel.updateOne(
			{ userId: oid(lifer.id) },
			{ $set: { plusUntil: PLUS_LIFETIME } }
		);
		await adjust(admin, lifer, 10);
		const summary = await call("GET", "/api/commerce/tickets", { user: lifer });
		expect(await json<{ plusLifetime: boolean }>(summary)).toMatchObject({
			plusLifetime: true,
		});
		const res = await redeem(lifer);
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("PLUS_LIFETIME");
		expect(await balanceOf(lifer)).toBe(10);
	});

	test("a stale price is refused, never charged", async () => {
		await adjust(admin, player, 10);
		const res = await redeem(player, { cost: 5, days: 7 });
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("PRICE_CHANGED");
		expect(await balanceOf(player)).toBe(10);
	});

	test("there is no route that turns tickets into gems or credits", async () => {
		for (const path of [
			"/api/commerce/tickets/exchange",
			"/api/commerce/tickets/convert",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: two probes
			const res = await call("POST", path, {
				body: { currency: "gems" },
				user: player,
			});
			expect(res.status).toBe(404);
		}
		const res = await call("POST", "/api/commerce/tickets/redeem", {
			body: { cost: 10, currency: "gems", days: 7 },
			user: player,
		});
		const profile = await ProfileModel.findOne({
			userId: oid(player.id),
		}).lean<{
			gems?: number;
		}>();
		expect(res.status).toBe(200);
		expect(profile?.gems).toBe(1000);
	});
});

describe("staff tools", () => {
	test("only admins grant, remove or change settings", async () => {
		expect((await adjust(player, other, 5)).status).toBe(403);
		expect((await adjust(mod, other, 5)).status).toBe(403);
		const put = (user: Player) =>
			call("PUT", "/api/admin/tickets/settings", {
				body: {
					perReport: 2,
					perWorkshop: 5,
					reason: "new rates",
					redeemCost: 12,
					redeemDays: 7,
				},
				user,
			});
		expect((await put(player)).status).toBe(403);
		expect((await put(mod)).status).toBe(403);
		const res = await put(admin);
		expect(res.status).toBe(200);
		expect(await json(res)).toMatchObject({ perReport: 2, redeemCost: 12 });
		const summary = await json<{ settings: { redeemCost: number } }>(
			await call("GET", "/api/commerce/tickets", { user: player })
		);
		expect(summary.settings.redeemCost).toBe(12);
	});

	test("a removal needs a reason, stops at 0 and is logged", async () => {
		const noReason = await call(
			"POST",
			`/api/admin/tickets/users/${other.id}/adjust`,
			{ body: { delta: -5 }, user: admin }
		);
		expect(noReason.status).toBe(400);
		const before = await balanceOf(other);
		const res = await adjust(admin, other, -(before + 5));
		expect(res.status).toBe(200);
		expect(await json(res)).toMatchObject({ balance: 0, shortfall: 5 });
		const log = await ServerLogModel.findOne({
			message: REMOVED_LOG,
		}).lean();
		expect(log).not.toBeNull();
	});

	test("the ledger lists every change, newest first", async () => {
		const res = await call("GET", "/api/commerce/tickets/entries?limit=50", {
			user: player,
		});
		expect(res.status).toBe(200);
		const { items } = await json<{
			items: { balanceAfter: number; reason: string }[];
		}>(res);
		expect(items.length).toBeGreaterThan(3);
		expect(items[0]?.balanceAfter).toBe(await balanceOf(player));
		const staff = await call(
			"GET",
			`/api/admin/tickets/users/${player.id}/entries`,
			{
				user: admin,
			}
		);
		expect(staff.status).toBe(200);
		expect(
			(
				await call("GET", `/api/admin/tickets/users/${player.id}/entries`, {
					user: mod,
				})
			).status
		).toBe(403);
	});
});
