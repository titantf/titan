// The credit part of the welcome boost (#1716): the starting credits once per
// Steam account after active minutes, the extra credits for playing only, the
// days in which they cannot be sent away, and the launch payout.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { WelcomeBoostRules } from "@hype/contracts/welcome-boost";
import {
	GamePlaytimeDayModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	SERVERS_CONFIG_KEY,
	ServersConfigModel,
	WelcomeBoostModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { App } from "../../app";
import { playCents, welcomeCreditPct } from "../game/core/play-credits";
import { clearBoostCache } from "../game/economy/boosts";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer, type SimServer } from "../game/testing/sim";
import type { LootDrop } from "../legends/loot-items";
import { addWelcomeCredits } from "../legends/loot-welcome";
import { makeTrader, offerInput } from "../market/market.fixtures";
import { getOrCreateSecret } from "../market/trade-partner";
import { acceptOffer, sendOffer } from "../market/trades";
import { assertTransferAllowed } from "../market/transfer-guard";
import { DAY_MS } from "./give";
import { launchWelcomeCredits } from "./launch-credits";
import { payWelcomeStart, type StartRow } from "./start";

const A = "76561198000004331";
const B = "76561198000004332";
const START_CENTS = 100_000;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["WelcomeBoost"], { rewardPlugins: true });
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	clearBoostCache();
});

const turnOn = (rules: Partial<WelcomeBoostRules> = {}) =>
	ServersConfigModel.updateOne(
		{ key: SERVERS_CONFIG_KEY },
		{ $set: { welcomeBoost: { creditsOn: true, enabled: true, ...rules } } },
		{ upsert: true }
	);

/** A running boost of an account, with or without the credit part. */
const boost = (
	who: { steamId?: string | null; userId: mongoose.Types.ObjectId | string },
	over: Record<string, unknown> = {}
) =>
	WelcomeBoostModel.create({
		creditPct: 50,
		endsAt: new Date(Date.now() + 3 * DAY_MS),
		kind: "new",
		pct: 50,
		startCents: START_CENTS,
		startsAt: new Date(Date.now() - 4 * DAY_MS),
		steamId: who.steamId ?? undefined,
		userId: who.userId,
		...over,
	});

const boostOf = (steamId: string) =>
	WelcomeBoostModel.findOne({ steamId }).lean();

const creditsOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }).lean())?.credits ?? 0;

const payouts = () =>
	LedgerEntryModel.countDocuments({ reason: "welcome.start" });

/** One counter flush of play; returns the chat line that came with it. */
async function play(sim: SimServer, seconds: { afk?: number; red: number }) {
	for (const [key, delta] of Object.entries(seconds)) {
		sim.counter(A, `playtime:${key}`, delta);
	}
	sim.flushCounters(A);
	const { responses } = await sim.flush();
	const notice = responses[0]?.body?.notices.find(
		(n) => n.kind === "economy.welcomeBoost"
	);
	return (notice?.data as { text: string } | undefined)?.text;
}

describe("the starting credits", () => {
	test("after the active minutes, AFK not counted, and only once", async () => {
		await turnOn();
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		expect(await boostOf(A)).toMatchObject({
			creditPct: 50,
			startCents: START_CENTS,
			startPaidAt: null,
		});
		await WelcomeBoostModel.updateOne({ steamId: A }, { activeSeconds: 595 });
		expect(await play(sim, { afk: 8, red: 8 })).toBeUndefined();
		expect(await creditsOf(A)).toBe(0);
		expect(await play(sim, { red: 8 })).toStartWith(
			"You got $1,000 in credits for your first 10 minutes of play!"
		);
		expect(await creditsOf(A)).toBe(START_CENTS);
		expect(await play(sim, { red: 8 })).toBeUndefined();
		expect(await payouts()).toBe(1);
		expect(
			await NotificationModel.countDocuments({ type: "boost.start" })
		).toBe(1);
	});

	test("two payouts of one row at once pay one time", async () => {
		const a = await makeTrader("a");
		const row = (await boost(a)).toObject() as unknown as StartRow;
		const pay = () =>
			withTransaction((session) =>
				payWelcomeStart(row, { minutes: 10, now: new Date(), session })
			);
		const got = await Promise.all([pay(), pay()]);
		expect(got.filter(Boolean)).toHaveLength(1);
		expect(await pay()).toBeNull();
		expect(await payouts()).toBe(1);
	});

	test("a deleted account that comes back is no new player again", async () => {
		await turnOn();
		// What a deletion leaves: the row, with the user id of the old account.
		const gone = new mongoose.Types.ObjectId();
		await boost({ steamId: A, userId: gone }, { activeSeconds: 595 });
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		expect(await play(sim, { red: 8 })).toBeUndefined();
		expect(await creditsOf(A)).toBe(0);
		expect(await payouts()).toBe(0);
		expect(await boostOf(A)).toMatchObject({
			activeSeconds: 595,
			startPaidAt: null,
			userId: gone,
		});
		expect(
			await NotificationModel.countDocuments({ type: "boost.welcome" })
		).toBe(0);
	});

	test("a returning player gets the XP boost and no credits", async () => {
		await turnOn();
		await ProfileModel.create({
			lastPlayedAt: new Date(Date.now() - 400 * DAY_MS),
			legacyId: 31,
			name: "Player",
			steamId: A,
			userId: new mongoose.Types.ObjectId(),
		});
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		expect(await boostOf(A)).toMatchObject({
			creditPct: 0,
			kind: "returning",
			pct: 50,
			startCents: 0,
		});
	});

	test("off: the boost is the XP alone", async () => {
		await turnOn({ creditsOn: false });
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		expect(await boostOf(A)).toMatchObject({ creditPct: 0, startCents: 0 });
	});
});

describe("the extra credits", () => {
	test("on legend loot, in the amount and its name, until the end", async () => {
		const a = await makeTrader("a");
		const row = await boost(a);
		const userId = new mongoose.Types.ObjectId(String(a.userId));
		const loot = (at: Date) =>
			withTransaction(async (session) => {
				const drops: LootDrop[] = [
					{
						amount: 501,
						inventoryId: null,
						itemId: null,
						kind: "credits",
						name: "$5.01",
						quality: null,
					},
				];
				await addWelcomeCredits(drops, userId, at, session);
				return drops[0];
			});
		expect(await loot(new Date())).toMatchObject({
			amount: 751,
			name: "$7.51",
		});
		expect(await loot(row.endsAt)).toMatchObject({ amount: 501 });
	});

	test("on play rewards only, never on trades, sales or the arcade", async () => {
		const a = await makeTrader("a");
		const row = await boost(a);
		const userId = new mongoose.Types.ObjectId(String(a.userId));
		const pct = (reason: string, type = "counters.delta", at = new Date()) =>
			withTransaction((session) =>
				welcomeCreditPct({ occurredAt: at, session, type }, userId, reason)
			);
		expect(await pct("levelUp")).toBe(50);
		expect(await pct("contracts.turnIn", "site.contracts.turnIn")).toBe(50);
		expect(await pct("items.sell")).toBe(0);
		expect(await pct("levelUp", "site.arcade.climb.run")).toBe(0);
		expect(await pct("levelUp", "site.farm.harvest")).toBe(0);
		expect(await pct("levelUp", "site.fortune.map_reward")).toBe(0);
		expect(await pct("levelUp", "site.daily-games.play")).toBe(0);
		// Damage on a legend is dealt on a server.
		expect(await pct("levelUp", "site.legends.tier")).toBe(50);
		expect(await pct("levelUp", "counters.delta", row.endsAt)).toBe(0);
		// Both bonuses are of the base.
		expect(playCents(101, { rebirths: 0, welcomePct: 50 }, "levelUp")).toBe(
			151
		);
	});
});

describe("the first days", () => {
	test("credits can be received and spent, not sent or traded", async () => {
		const fresh = await makeTrader("fresh", { credits: 1000 });
		const old = await makeTrader("old", { credits: 1000 });
		await boost(fresh);
		const toOld = await getOrCreateSecret(old.userId);
		await expect(
			sendOffer(fresh, offerInput(old, toOld, { myCredits: 100 }))
		).rejects.toMatchObject({ code: "NEW_ACCOUNT_HOLD", status: 403 });
		// The other way round is fine: they only receive.
		const toFresh = await getOrCreateSecret(fresh.userId);
		const gift = await sendOffer(
			old,
			offerInput(fresh, toFresh, { myCredits: 100 })
		);
		await acceptOffer(fresh, gift.id);
		// Asked for credits, they cannot accept.
		const ask = await sendOffer(
			old,
			offerInput(fresh, toFresh, { theirCredits: 100 })
		);
		await expect(acceptOffer(fresh, ask.id)).rejects.toMatchObject({
			code: "NEW_ACCOUNT_HOLD",
		});
	});

	test("ends with the boost, and holds nobody without starting credits", async () => {
		const a = await makeTrader("a");
		const b = await makeTrader("b");
		const row = await boost(a);
		await boost(b, { startCents: 0 });
		const buy = (actor: typeof a, now = new Date()) =>
			withTransaction((session) =>
				assertTransferAllowed({
					actor,
					creditsFrom: [actor],
					kind: "market",
					now,
					session,
				})
			);
		await expect(buy(a)).rejects.toMatchObject({ code: "NEW_ACCOUNT_HOLD" });
		await buy(a, row.endsAt);
		await buy(b);
	});
});

describe("the launch", () => {
	test("counts first, pays on request, and never twice", async () => {
		const a = await makeTrader("a");
		const b = await makeTrader("b");
		const off = { creditPct: 0, startCents: 0 };
		await boost(a, off);
		await boost(b, off);
		const day = (steamId: string, red: number, afk: number) =>
			GamePlaytimeDayModel.create({
				afk,
				day: "2026-12-24",
				expiresAt: new Date(Date.now() + DAY_MS),
				red,
				steamId,
				total: red,
			});
		await day(String(a.steamId), 700, 50);
		await day(String(b.steamId), 700, 400);
		// Returning players are no part of it.
		await boost(
			{ steamId: B, userId: new mongoose.Types.ObjectId() },
			{ ...off, kind: "returning" }
		);
		// A deleted account keeps its row, and there is nobody to pay.
		await boost({ steamId: A, userId: new mongoose.Types.ObjectId() }, off);
		const counts = { due: 1, dueCents: START_CENTS, players: 2, waiting: 1 };
		expect(await launchWelcomeCredits()).toMatchObject({ ...counts, paid: 0 });
		expect(await payouts()).toBe(0);
		expect(await ServersConfigModel.countDocuments({})).toBe(0);

		expect(await launchWelcomeCredits({ write: true })).toMatchObject({
			...counts,
			paid: 1,
			paidCents: START_CENTS,
		});
		expect(await creditsOf(String(a.steamId))).toBe(START_CENTS);
		expect(await boostOf(String(b.steamId))).toMatchObject({
			activeSeconds: 300,
			creditPct: 50,
			startCents: START_CENTS,
			startPaidAt: null,
		});

		expect(await launchWelcomeCredits({ write: true })).toMatchObject({
			already: 1,
			due: 0,
			paid: 0,
			players: 1,
		});
		expect(await payouts()).toBe(1);
	});

	test("with a limit it ends there, and the next run pays the rest", async () => {
		const off = { creditPct: 0, startCents: 0 };
		for (const name of ["a", "b", "c"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one trader at a time
			const trader = await makeTrader(name);
			await boost(trader, off);
			await GamePlaytimeDayModel.create({
				afk: 0,
				day: "2026-12-24",
				expiresAt: new Date(Date.now() + DAY_MS),
				red: 700,
				steamId: String(trader.steamId),
				total: 700,
			});
		}
		expect(await launchWelcomeCredits({ limit: 1, write: true })).toMatchObject(
			{ left: 2, paid: 1, players: 3 }
		);
		expect(await payouts()).toBe(1);
		expect(await launchWelcomeCredits({ write: true })).toMatchObject({
			already: 1,
			left: 0,
			paid: 2,
		});
		expect(await payouts()).toBe(3);
	});
});
