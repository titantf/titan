// Who may withdraw metal (#1695): every requirement on its own, Steam that
// does not answer, and what the daily limit counts.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { WITHDRAWAL_DEFAULTS } from "@hype/contracts/withdrawal-limits";
import type { WithdrawalRequirement } from "@hype/contracts/withdrawal-requirements";
import {
	AccountDeletionModel,
	BanModel,
	ExchangeOrderModel,
	type ExchangeOrderStatus,
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
	SteamBanCheckModel,
	StockModel,
	TradeBanModel,
	TradeRatingModel,
	WithdrawalSettingsModel,
} from "@hype/db";

import { createSteamWebApi } from "../tf2/steam/web-api";
import { withdrawGems } from "./exchange";
import { setSteamBanReader, steamBanState } from "./steam-bans";
import {
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";
import { cleanSteamAnswer } from "./testing/open-withdrawals";
import { giveTestTradeBan, rateTestPlayer } from "./testing/trade-standing";
import { checkWithdrawals, withdrawalRequirements } from "./withdrawal-rules";

setupTestDb("withdrawal-rules");

const DAY_MS = 86_400_000;
const HOUR_S = 3600;
const key = () => crypto.randomUUID();
const ago = (days: number) => new Date(Date.now() - days * DAY_MS);

/** Answers Steam gives, by SteamID64; anyone else is not banned. */
const steam = new Map<string, unknown>();
let asked = 0;

/** A player who meets every default requirement, exactly. */
async function player(extra: Record<string, unknown> = {}) {
	const userId = await makeUser(
		{ gems: 100_000 },
		{ joinedAt: ago(14), score: 25_000, ...extra }
	);
	const steamId = (await profileOf(userId))?.steamId ?? "";
	await ServerPlaytimeModel.create({ steamId, total: 10 * HOUR_S });
	return { steamId, userId };
}
type Player = Awaited<ReturnType<typeof player>>;

/** An earlier withdrawal of this player. */
const earlier = (
	userId: Oid,
	refined: number,
	date: Date,
	status: ExchangeOrderStatus = "pending"
) =>
	ExchangeOrderModel.create({
		amount: refined * 9,
		date,
		gemsSpent: refined * 1000,
		status,
		type: "Withdraw Gems",
		userId,
	});

async function missingOf(userId: Oid): Promise<WithdrawalRequirement[]> {
	const { requirements } = await withdrawalRequirements(userId);
	return requirements.filter((r) => r.state !== "met");
}

beforeEach(async () => {
	await Promise.all(
		[
			BanModel,
			ExchangeOrderModel,
			ServerPlaytimeModel,
			SteamBanCheckModel,
			StockModel,
			TradeBanModel,
			TradeRatingModel,
			WithdrawalSettingsModel,
		].map((m) => m.collection.deleteMany({}))
	);
	await StockModel.create({ priceCents: 5, quantity: 1000, type: "refined" });
	steam.clear();
	asked = 0;
	setSteamBanReader((steamId) => {
		asked += 1;
		const answer = steam.get(steamId) ?? cleanSteamAnswer(steamId);
		return answer instanceof Error
			? Promise.reject(answer)
			: Promise.resolve(answer);
	});
});
afterAll(() => setSteamBanReader(null));

describe("each requirement at the order", () => {
	test("a player who meets all of them withdraws", async () => {
		const { userId } = await player();
		const view = await withdrawalRequirements(userId);
		expect(view.allowed).toBe(true);
		expect(view.requirements.map((r) => r.key)).toEqual([
			"steam",
			"level",
			"playtime",
			"accountAge",
			"titanBan",
			"tradeBan",
			"steamBan",
			"reputation",
			"gems",
			"dailyLimit",
		]);
		const { order } = await withdrawGems(userId, 10, key());
		expect(order.status).toBe("pending");
	});

	const profile = (p: Player, $set: Record<string, unknown>) =>
		ProfileModel.updateOne({ userId: p.userId }, { $set });
	const cases: [
		name: string,
		missing: string,
		state: string,
		change: (p: Player) => unknown,
	][] = [
		[
			"no Steam account",
			"steam",
			"missing",
			async (p) => {
				const steamId = `none-${p.steamId}`;
				await profile(p, { steamId });
				await ServerPlaytimeModel.updateOne(
					{ steamId: p.steamId },
					{ $set: { steamId } }
				);
			},
		],
		["level 24", "level", "missing", (p) => profile(p, { score: 24_999 })],
		[
			"a second short of 10 hours",
			"playtime",
			"missing",
			(p) =>
				ServerPlaytimeModel.updateOne(
					{ steamId: p.steamId },
					{ $set: { total: 10 * HOUR_S - 1 } }
				),
		],
		[
			"an account of 13 days",
			"accountAge",
			"missing",
			(p) => profile(p, { joinedAt: ago(13) }),
		],
		[
			"a titan ban",
			"titanBan",
			"missing",
			(p) =>
				BanModel.create({
					permanent: true,
					reason: "test",
					steamId: p.steamId,
				}),
		],
		[
			"a ban on one server",
			"titanBan",
			"missing",
			(p) =>
				BanModel.create({
					expiresAt: ago(-1),
					reason: "test",
					servers: ["x10"],
					steamId: p.steamId,
				}),
		],
		[
			"a trade ban on titan",
			"tradeBan",
			"missing",
			(p) => giveTestTradeBan(p.userId, p.steamId),
		],
		[
			"a reputation below zero",
			"reputation",
			"missing",
			(p) => rateTestPlayer(p.userId, 1, "negative"),
		],
		[
			"a Steam trade ban",
			"steamBan",
			"missing",
			(p) =>
				steam.set(p.steamId, {
					players: [
						{
							CommunityBanned: false,
							EconomyBan: "probation",
							SteamId: p.steamId,
						},
					],
				}),
		],
		[
			"no answer from Steam",
			"steamBan",
			"unknown",
			(p) => steam.set(p.steamId, new Error("down")),
		],
		[
			"an answer without this account",
			"steamBan",
			"unknown",
			(p) => steam.set(p.steamId, { players: [] }),
		],
		[
			"no gems that can be withdrawn",
			"gems",
			"missing",
			(p) => profile(p, { gemsWithdrawable: 0 }),
		],
		[
			"the daily limit used up",
			"dailyLimit",
			"missing",
			(p) => earlier(p.userId, 10, new Date()),
		],
	];
	for (const [name, missing, state, change] of cases) {
		test(`${name}: refused, and nothing is taken`, async () => {
			const p = await player();
			await change(p);
			const list = await missingOf(p.userId);
			expect(list.map((r) => r.key)).toContain(
				missing as WithdrawalRequirement["key"]
			);
			await expect(withdrawGems(p.userId, 1, key())).rejects.toMatchObject({
				code: "REQUIREMENTS_NOT_MET",
				details: { requirements: [{ key: missing, state }] },
				status: 403,
			});
			expect((await profileOf(p.userId))?.gems).toBe(100_000);
			expect((await StockModel.findOne().lean())?.quantity).toBe(1000);
		});
	}

	test("an ended or lifted ban does not count", async () => {
		const p = await player();
		await BanModel.create([
			{ expiresAt: ago(1), reason: "test", steamId: p.steamId },
			{
				permanent: true,
				reason: "test",
				revokedAt: ago(1),
				steamId: p.steamId,
			},
		]);
		expect(await missingOf(p.userId)).toEqual([]);
	});

	test("an ended or lifted trade ban does not count", async () => {
		const p = await player();
		await giveTestTradeBan(p.userId, p.steamId, { expiresAt: ago(1) });
		await giveTestTradeBan(p.userId, p.steamId, { liftedAt: ago(1) });
		expect(await missingOf(p.userId)).toEqual([]);
	});

	test("staff set the lowest reputation, also below zero", async () => {
		const p = await player();
		const lowest = (minReputation: number) =>
			WithdrawalSettingsModel.updateOne(
				{ key: "withdrawals" },
				{
					$set: { ...WITHDRAWAL_DEFAULTS, minReputation },
				},
				{ upsert: true }
			);
		await rateTestPlayer(p.userId, 2, "negative");
		await lowest(-2);
		expect(await missingOf(p.userId)).toEqual([]);
		await lowest(-1);
		expect(await missingOf(p.userId)).toEqual([
			{ have: -2, key: "reputation", need: -1, state: "missing" },
		]);
	});

	test("a rating that does not count changes nothing", async () => {
		const p = await player();
		await rateTestPlayer(p.userId, 1, "negative");
		await TradeRatingModel.updateMany({}, { $set: { counted: false } });
		expect(await missingOf(p.userId)).toEqual([]);
	});

	test("an old account with no known date is old enough", async () => {
		const p = await player();
		await ProfileModel.updateOne(
			{ userId: p.userId },
			{ $set: { joinedAt: new Date(0) } }
		);
		expect(await missingOf(p.userId)).toEqual([]);
	});

	test("the refusal says what is missing", async () => {
		const p = await player({ score: 3000 });
		await expect(withdrawGems(p.userId, 1, key())).rejects.toThrow(
			"You cannot withdraw this yet. Level 25. You are level 3. 22 levels to go."
		);
	});

	test("a repeated request returns its order, whatever changed since", async () => {
		const p = await player();
		const k = key();
		const first = await withdrawGems(p.userId, 1, k);
		await ProfileModel.updateOne({ userId: p.userId }, { $set: { score: 0 } });
		const again = await withdrawGems(p.userId, 1, k);
		expect(again.order.id).toBe(first.order.id);
	});

	test("an account that is being deleted: refused, one that waits is not", async () => {
		const p = await player();
		await AccountDeletionModel.create({
			keepUntil: ago(-30),
			runAfter: new Date(),
			userId: p.userId,
		});
		await withdrawGems(p.userId, 1, key());
		await AccountDeletionModel.updateOne(
			{ userId: p.userId },
			{ $set: { status: "running" } }
		);
		await expect(withdrawGems(p.userId, 1, key())).rejects.toMatchObject({
			code: "DELETION_STARTED",
			status: 409,
		});
		expect((await profileOf(p.userId))?.gems).toBe(99_000);
		expect(await ExchangeOrderModel.countDocuments()).toBe(1);
	});
});

describe("Steam's answer", () => {
	test("is asked for one account and used again for a while", async () => {
		const urls: URL[] = [];
		const { steamId } = await player();
		setSteamBanReader(
			createSteamWebApi({
				fetch: ((url: URL) => {
					urls.push(url);
					return Promise.resolve(Response.json(cleanSteamAnswer(steamId)));
				}) as unknown as typeof fetch,
				key: () => "test",
			}).playerBans
		);
		const now = Date.now();
		const at = (ms: number) => steamBanState(steamId, 60_000, new Date(ms));
		expect(await at(now)).toBe("clean");
		expect(await at(now + 59_000)).toBe("clean");
		expect(urls).toHaveLength(1);
		expect(urls[0]?.pathname).toBe("/ISteamUser/GetPlayerBans/v1/");
		expect(urls[0]?.searchParams.get("steamids")).toBe(steamId);
		expect(await at(now + 61_000)).toBe("clean");
		expect(urls).toHaveLength(2);
	});

	test("an old good answer never stands in for a missing one", async () => {
		const { steamId } = await player();
		const now = Date.now();
		expect(await steamBanState(steamId, 60_000, new Date(now))).toBe("clean");
		steam.set(steamId, new Error("down"));
		expect(await steamBanState(steamId, 60_000, new Date(now + 61_000))).toBe(
			"unknown"
		);
		expect(asked).toBe(2);
	});
});

describe("the daily limit", () => {
	const limitOf = async (userId: Oid) => {
		const { requirements } = await withdrawalRequirements(userId);
		return requirements.find((r) => r.key === "dailyLimit");
	};

	test("grows with the level, up to the maximum", async () => {
		const low = await player({ score: 25_000 + 5 * 20_000 });
		const high = await player({ score: 25_000 + 500 * 20_000 });
		expect(await limitOf(low.userId)).toMatchObject({ have: 0, need: 15 });
		expect(await limitOf(high.userId)).toMatchObject({ have: 0, need: 50 });
	});

	test("grows with the reputation up to 10, and a bad one does not lower it", async () => {
		const good = await player();
		const bad = await player();
		const best = await player();
		await rateTestPlayer(good.userId, 3, "positive");
		await rateTestPlayer(bad.userId, 3, "negative");
		await rateTestPlayer(best.userId, 60, "positive");
		expect(await limitOf(good.userId)).toMatchObject({ need: 13 });
		expect(await limitOf(bad.userId)).toMatchObject({ need: 10 });
		expect(await limitOf(best.userId)).toMatchObject({ need: 20 });
		await withdrawGems(good.userId, 13, key());
		await expect(withdrawGems(good.userId, 1, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
		});
	});

	test("leaves room for one more item until the last scrap (#5437)", async () => {
		const some = await player();
		const none = await player();
		// 89 and 90 scrap of the 10 refined.
		await earlier(some.userId, 89 / 9, ago(0.5));
		await earlier(none.userId, 10, ago(0.5));
		expect(await limitOf(some.userId)).toMatchObject({ state: "met" });
		expect(await limitOf(none.userId)).toMatchObject({ state: "missing" });
	});

	test("counts a failed withdrawal: it can still be delivered", async () => {
		const { userId } = await player();
		await earlier(userId, 7, ago(0.5), "failed");
		expect(await limitOf(userId)).toMatchObject({ have: 7, need: 10 });
		await expect(withdrawGems(userId, 4, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
		});
	});

	test("counts open and delivered withdrawals of the last 24 hours", async () => {
		const { userId } = await player();
		await earlier(userId, 2, ago(0.5));
		await earlier(userId, 3, ago(0.9), "delivered");
		await earlier(userId, 4, ago(0.5), "refunded");
		await earlier(userId, 5, ago(1.1), "delivered");
		expect(await limitOf(userId)).toMatchObject({ have: 5, need: 10 });
		await withdrawGems(userId, 5, key());
		await expect(withdrawGems(userId, 1, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
		});
	});

	test("an order that is checked again does not count itself or later ones", async () => {
		const { steamId, userId } = await player();
		const before = await earlier(userId, 4, ago(0.6));
		const order = await earlier(userId, 6, ago(0.5));
		await earlier(userId, 4, ago(0.1));
		const [list = []] = await checkWithdrawals(
			[
				{
					gems: 6000,
					order: {
						gemsWithdrawable: 6000,
						id: order._id,
						placedAt: order.date ?? new Date(),
					},
					refined: 6,
					userId,
				},
			],
			new Map([[steamId, "clean"]]),
			new Date()
		);
		expect(before.amount).toBe(36);
		expect(list.find((r) => r.key === "dailyLimit")).toEqual({
			have: 4,
			key: "dailyLimit",
			need: 10,
			state: "met",
		});
	});

	test("orders placed at the same moment cannot pass it together", async () => {
		const { userId } = await player();
		const { ok } = await race(4, () => withdrawGems(userId, 5, key()));
		expect(ok).toHaveLength(2);
		expect((await profileOf(userId))?.gems).toBe(90_000);
	});
});

test("a player with no profile gets a clear error", async () => {
	await expect(
		withdrawalRequirements(new mongoose.Types.ObjectId())
	).rejects.toMatchObject({ code: "PROFILE_NOT_FOUND" });
});
