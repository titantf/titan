// Arm rules: every converted job is scheduled at its record's due time, a
// moved due time moves the row, a closed or deleted record cancels it.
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

const db = await import("@hype/db");
const { DelayedJobModel, GiveawayModel, mongoose } = db;
await import("../../services");
const { CASINO_ESCROW_TIMEOUT_SECONDS, DEFAULT_CONTRACT_TIME_LIMIT_SECONDS } =
	await import("@hype/game-contract");
const { armRules } = await import("./arm-rules");
const { armChanged, armWrites, DUE_MARGIN_MS, rearmOpen } = await import(
	"./arming"
);
const { contractOverdueAt, SIDE_SWEEP_DELAY_SECONDS } = await import(
	"../../services/game/challenges-contracts/overdue"
);
const { triggerRules } = await import("./triggers");
const { jobs } = await import("../registry");
const { scheduleIntervalMs } = await import("../interval");
const { queueRows } = await import("../test-helpers");

type ArmRule = import("./arming").ArmRule;

beforeAll(async () => {
	await resetTestDatabase();
	await DelayedJobModel.init();
}, 60_000);

beforeEach(async () => {
	await DelayedJobModel.deleteMany({});
	await GiveawayModel.collection.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const H = 3_600_000;
const now = new Date("2026-12-01T10:00:00.000Z");
const at = (ms: number) => new Date(now.getTime() + ms);
const ruleOf = (model: { collection: { collectionName: string } }) => {
	const rule = armRules.find(
		(r) => r.collection === model.collection.collectionName
	);
	if (!rule) {
		throw new Error(`no rule for ${model.collection.collectionName}`);
	}
	return rule;
};
const due = async (rule: ArmRule, doc: Record<string, unknown>) =>
	(await rule.due([{ _id: new mongoose.Types.ObjectId(), ...doc }], now))[0];

describe("due times", () => {
	test("giveaways at endsAt while active", async () => {
		const rule = ruleOf(db.GiveawayModel);
		expect(await due(rule, { endsAt: at(H), status: "active" })).toEqual([
			at(H),
		]);
		expect(await due(rule, { endsAt: at(H), status: "ended" })).toEqual([null]);
	});

	test("super jackpot: drawAt, else the lone refund 24 h after the deposit", async () => {
		const rule = ruleOf(db.JackpotModel);
		expect(
			await due(rule, { drawAt: at(H), ended: false, lastDepositAt: at(0) })
		).toEqual([at(H)]);
		expect(await due(rule, { ended: false, lastDepositAt: at(0) })).toEqual([
			at(24 * H),
		]);
		expect(await due(rule, { ended: false })).toEqual([null]);
		expect(await due(rule, { drawAt: at(H), ended: true })).toEqual([null]);
	});

	test("events: live post at startAt, RSVP reminder 30 min before, posts 60, 30 and 5 min before, nothing when deleted or pending", async () => {
		const rule = ruleOf(db.EventModel);
		const base = { deleted: false, pending: false };
		expect(await due(rule, { ...base, startAt: at(2 * H) })).toEqual([
			at(2 * H),
			at(2 * H - 30 * 60_000),
			at(H),
			at(2 * H - 30 * 60_000),
			at(2 * H - 5 * 60_000),
		]);
		// 20 minutes ahead: the hour post's time has passed, the half hour one is due now.
		expect(await due(rule, { ...base, startAt: at(20 * 60_000) })).toEqual([
			at(20 * 60_000),
			at(-10 * 60_000),
			null,
			at(-10 * 60_000),
			at(15 * 60_000),
		]);
		// Started 5 minutes ago: the live post is still due (catch-up window), the reminder is not.
		expect(await due(rule, { ...base, startAt: at(-5 * 60_000) })).toEqual([
			at(-5 * 60_000),
			null,
			null,
			null,
			null,
		]);
		expect(await due(rule, { ...base, startAt: at(-20 * 60_000) })).toEqual([
			null,
			null,
			null,
			null,
			null,
		]);
		expect(
			await due(rule, { deleted: true, pending: false, startAt: at(H) })
		).toEqual([null, null, null, null, null]);
		expect(
			await due(rule, { deleted: false, pending: true, startAt: at(H) })
		).toEqual([null, null, null, null, null]);
	});

	test("community week at expiresAt; key orders at expiresAt + grace while pending", async () => {
		expect(
			await due(ruleOf(db.CommunityChallengeWeekModel), { expiresAt: at(H) })
		).toEqual([at(H)]);
		const orders = ruleOf(db.KeyPaymentOrderModel);
		expect(await due(orders, { expiresAt: at(H), status: "pending" })).toEqual([
			at(H + 2 * 60_000),
		]);
		expect(await due(orders, { expiresAt: at(H), status: "paid" })).toEqual([
			null,
		]);
	});

	test("game casino escrow: 2 h after the last event while open", async () => {
		const ttl = CASINO_ESCROW_TIMEOUT_SECONDS * 1000;
		for (const [model, open] of [
			[db.GameJackpotRoundModel, "open"],
			[db.GameTowerRunModel, "active"],
			[db.GameDuelModel, "open"],
		] as const) {
			const rule = ruleOf(model);
			// biome-ignore lint/performance/noAwaitInLoops: three rules
			expect(await due(rule, { lastEventAt: at(0), status: open })).toEqual([
				at(ttl),
			]);
			expect(
				await due(rule, { lastEventAt: at(0), status: "refunded" })
			).toEqual([null]);
		}
	});

	test("contract runs: deadline plus grace while open (default limit without meta)", async () => {
		const rule = ruleOf(db.ContractRunModel);
		const contractId = new mongoose.Types.ObjectId();
		expect(
			await due(rule, { acceptedAt: at(0), contractId, status: "active" })
		).toEqual([contractOverdueAt(at(0), DEFAULT_CONTRACT_TIME_LIMIT_SECONDS)]);
		expect(
			await due(rule, { acceptedAt: at(0), contractId, status: "overdue" })
		).toEqual([null]);
	});

	test("side contract runs: soon after the deadline, only while unfinished", async () => {
		const rule = ruleOf(db.ContractRunModel);
		const run = {
			acceptedAt: at(0),
			category: "side",
			contractId: new mongoose.Types.ObjectId(),
		};
		const seconds =
			DEFAULT_CONTRACT_TIME_LIMIT_SECONDS + SIDE_SWEEP_DELAY_SECONDS;
		expect(rule.projection.category).toBe(1);
		expect(await due(rule, { ...run, status: "active" })).toEqual([
			at(seconds * 1000),
		]);
		expect(await due(rule, { ...run, status: "complete" })).toEqual([null]);
		expect(await due(rule, { ...run, status: "expired" })).toEqual([null]);
	});

	test("trade offers, coinflips, exchange orders, role grants", async () => {
		const offers = ruleOf(db.TradeOfferModel);
		expect(
			await due(offers, {
				createdAt: at(0),
				expiresAt: at(H),
				status: "pending",
			})
		).toEqual([at(H)]);
		expect(await due(offers, { createdAt: at(0), status: "pending" })).toEqual([
			at(db.TRADE_OFFER_TTL_MS),
		]);
		expect(await due(offers, { expiresAt: at(H), status: "accepted" })).toEqual(
			[null]
		);
		const flips = ruleOf(db.CoinflipModel);
		expect(
			await due(flips, { createdAt: at(0), ended: false, participantId: null })
		).toEqual([at(7 * 24 * H)]);
		expect(
			await due(flips, {
				createdAt: at(0),
				ended: false,
				participantId: new mongoose.Types.ObjectId(),
			})
		).toEqual([null]);
		const exchange = ruleOf(db.ExchangeOrderModel);
		expect(
			await due(exchange, { date: at(0), status: "awaiting_payment" })
		).toEqual([at(24 * H)]);
		expect(await due(exchange, { date: at(0), status: "paid" })).toEqual([
			null,
		]);
		expect(await due(ruleOf(db.RoleGrantModel), { expiresAt: at(H) })).toEqual([
			at(H),
		]);
		expect(await due(ruleOf(db.RoleGrantModel), { expiresAt: null })).toEqual([
			null,
		]);
	});

	test("renewal stops at nextAttemptAt while pending, nothing once done", async () => {
		const rule = ruleOf(db.RenewalStopModel);
		expect(
			await due(rule, { nextAttemptAt: at(H), status: "pending" })
		).toEqual([at(H)]);
		expect(await due(rule, { nextAttemptAt: at(H), status: "done" })).toEqual([
			null,
		]);
		expect(rule.jobs.map((j) => j.name)).toEqual([
			"commerce-stop-banned-renewals",
		]);
	});

	test("an update when the games show it, until it is told; old, ended and hidden ones never", async () => {
		const rule = ruleOf(db.UpdateEntryModel);
		const item = {
			createdAt: at(-H),
			date: at(H),
			game: { endsAt: at(48 * H), startsAt: at(H) },
		};
		const inGame = (game: Record<string, unknown>) => ({
			...item,
			game: { ...item.game, ...game },
		});
		expect(await due(rule, item)).toEqual([at(H)]);
		expect(await due(rule, inGame({ startsAt: at(-60_000) }))).toEqual([
			at(-60_000),
		]);
		// Written just now with a start in the past.
		expect(
			await due(rule, {
				...inGame({ startsAt: at(-24 * H) }),
				createdAt: at(0),
			})
		).toEqual([at(-24 * H)]);
		const quiet = [
			inGame({ startsAt: at(-2 * H) }),
			inGame({ toldAt: at(0) }),
			inGame({ endsAt: at(0), startsAt: at(-60_000) }),
			{ ...item, hidden: true },
			{ ...item, game: null },
		];
		expect(await Promise.all(quiet.map((doc) => due(rule, doc)))).toEqual(
			quiet.map(() => [null])
		);
	});

	test("an update for Discord at its date, once; the first of the two places counts", async () => {
		const rule = ruleOf(db.UpdateEntryModel);
		const item = {
			createdAt: at(-H),
			date: at(H),
			shows: { discord: true },
			updatedAt: at(-H),
		};
		expect(await due(rule, item)).toEqual([at(H)]);
		expect(
			await due(rule, {
				...item,
				game: { endsAt: at(48 * H), startsAt: at(2 * H) },
			})
		).toEqual([at(H)]);
		const quiet = [
			{ ...item, discordAt: at(0) },
			{ ...item, shows: { discord: false } },
			{ ...item, hidden: true },
			{ ...item, date: at(-48 * H), updatedAt: at(-48 * H) },
		];
		expect(await Promise.all(quiet.map((doc) => due(rule, doc)))).toEqual(
			quiet.map(() => [null])
		);
	});

	test("armWrites adds the margin and cancels what is not due", () => {
		const rule = ruleOf(db.EventModel);
		const id = new mongoose.Types.ObjectId();
		const writes = armWrites(
			rule,
			[{ _id: id }],
			[[at(H), null, null, null, null]]
		);
		expect(writes.schedule).toEqual([
			{ key: String(id), name: "event-report", runAt: at(H + DUE_MARGIN_MS) },
		]);
		expect(writes.cancel).toEqual([
			{ key: String(id), name: "push-event-reminders" },
			{ key: String(id), name: "event-report-hourly" },
			{ key: String(id), name: "event-report-30min" },
			{ key: String(id), name: "event-report-5min" },
		]);
	});
});

describe("coverage", () => {
	const queued = [
		"draw-giveaways",
		"draw-jackpot",
		"event-report",
		"push-event-reminders",
		"event-report-hourly",
		"event-report-30min",
		"event-report-5min",
		"community-challenge-refresh",
		"tradebot-expire-orders",
		"game-casino-expire",
		"game-contracts-overdue",
		"expire-trade-offers",
		"coinflip-expire-open",
		"commerce-expire-checkouts",
		"core-expire-role-grants",
		"commerce-stop-banned-renewals",
		"news-game-chat",
		"market-close-auctions",
		"casino-roulette-spin",
		"casino-blackjack-play",
		"casino-poker-play",
		"casino-bingo-draw",
		"casino-crash-end",
		"settle-vote-bets",
		"pay-vote-quizzes",
	];
	const triggered = [
		"push-dispatch",
		"social-activity-bridge",
		"global-chat-lines",
		"send-seeds",
		"push-seeding-alerts",
		"post-bells",
		"updates-hype-sync",
		"workshop-publish",
		"map-adds",
		"bulk-jobs",
	];

	test("every converted job is armed or triggered, registered, and keeps a slow backstop", () => {
		const armed = new Set(armRules.flatMap((r) => r.jobs.map((j) => j.name)));
		const fired = new Set(triggerRules.map((r) => r.job.name));
		expect([...armed].sort()).toEqual([...queued].sort());
		expect([...fired].sort()).toEqual([...triggered].sort());
		const registered = new Map(jobs.map((j) => [j.name, j]));
		for (const name of [...queued, ...triggered]) {
			const job = registered.get(name);
			expect(job).toBeDefined();
			// Every armed or triggered job is the registered instance (one lock).
			const interval = scheduleIntervalMs(job?.schedule ?? "", now) ?? 0;
			expect(interval).toBeGreaterThanOrEqual(2 * 60_000);
		}
		for (const rule of armRules) {
			for (const job of rule.jobs) {
				expect(registered.get(job.name)).toBe(job);
			}
		}
		for (const rule of triggerRules) {
			expect(registered.get(rule.job.name)).toBe(rule.job);
		}
	});

	test("the inline-folded jobs and the presence sweep run every 10 and 2 minutes", () => {
		const schedule = (name: string) =>
			jobs.find((j) => j.name === name)?.schedule ?? "";
		expect(
			scheduleIntervalMs(schedule("community-challenge-complete"), now)
		).toBe(10 * 60_000);
		expect(scheduleIntervalMs(schedule("game-community-fold"), now)).toBe(
			10 * 60_000
		);
		expect(scheduleIntervalMs(schedule("game-presence-sweep"), now)).toBe(
			2 * 60_000
		);
	});
});

describe("arming against the database", () => {
	const rule = () => ruleOf(GiveawayModel);
	const coll = () => GiveawayModel.collection;
	const change = (id: unknown, operationType: string) => ({
		_id: { t: Math.random() },
		documentKey: { _id: id },
		ns: { coll: coll().collectionName },
		operationType,
	});

	test("insert arms, an edit moves the row, closing or deleting cancels it", async () => {
		const endsAt = new Date(Date.now() + H);
		const { insertedId } = await coll().insertOne({
			endsAt,
			number: 1,
			status: "active",
		});
		await armChanged(rule(), [change(insertedId, "insert")]);
		let rows = await queueRows("draw-giveaways");
		expect(rows).toHaveLength(1);
		expect(rows[0]?.key).toBe(String(insertedId));
		expect(rows[0]?.runAt).toEqual(new Date(endsAt.getTime() + DUE_MARGIN_MS));

		const moved = new Date(Date.now() + 2 * H);
		await coll().updateOne({ _id: insertedId }, { $set: { endsAt: moved } });
		await armChanged(rule(), [change(insertedId, "update")]);
		rows = await queueRows("draw-giveaways");
		expect(rows).toHaveLength(1);
		expect(rows[0]?.runAt).toEqual(new Date(moved.getTime() + DUE_MARGIN_MS));

		await coll().updateOne({ _id: insertedId }, { $set: { status: "ended" } });
		await armChanged(rule(), [change(insertedId, "update")]);
		expect(await queueRows("draw-giveaways")).toHaveLength(0);

		await coll().updateOne({ _id: insertedId }, { $set: { status: "active" } });
		await armChanged(rule(), [change(insertedId, "update")]);
		expect(await queueRows("draw-giveaways")).toHaveLength(1);
		await coll().deleteOne({ _id: insertedId });
		await armChanged(rule(), [change(insertedId, "delete")]);
		expect(await queueRows("draw-giveaways")).toHaveLength(0);
	});

	test("a fresh start re-arms every open record", async () => {
		// Raw rows: the rule reads only endsAt and status (`number` is unique).
		await coll().insertMany([
			{ endsAt: new Date(Date.now() + H), number: 1, status: "active" },
			{ endsAt: new Date(Date.now() - H), number: 2, status: "active" },
			{ endsAt: new Date(Date.now() + H), number: 3, status: "ended" },
		]);
		expect(await rearmOpen(rule())).toBe(2);
		expect(await queueRows("draw-giveaways")).toHaveLength(2);
		// Idempotent: a second pass writes the same rows.
		expect(await rearmOpen(rule())).toBe(2);
		expect(await DelayedJobModel.countDocuments({})).toBe(2);
	});
});
