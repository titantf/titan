// Referral rewards: nothing is paid when a referral is claimed; both sides
// are paid once, after the referred account reached the bar; the caps hold
// (also when two referrals qualify at the same moment); rows from before the
// gate are never paid again; the job and a page visit racing pay once.
// Requires the local replica set.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	GamePlaytimeDayModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	REFERRAL_REWARD_GEMS,
	ReferralModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { checkReferralsOf, sweepReferrals } from "./referral-rewards";
import {
	REFERRAL_MAX_PAID_PER_30_DAYS,
	REFERRAL_MAX_PAID_TOTAL,
	REFERRAL_MIN_LEVEL,
	REFERRAL_MIN_PLAY_SECONDS,
	REFERRAL_QUALIFY_DAYS,
} from "./referral-rules";
import { referralsOverview } from "./referral-view";
import { claimReferral } from "./referrals";

const DAY = 86_400_000;
/** XP of the level the bar asks for (one level per 1,000 XP up to 25). */
const BAR_XP = REFERRAL_MIN_LEVEL * 1000;

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

interface Player {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

let seq = 0;
async function makeProfile(
	extra: Record<string, unknown> = {}
): Promise<Player> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	await ProfileModel.create({ name: `ref${seq}`, steamId, userId, ...extra });
	return { steamId, userId };
}

const gemsOf = async (p: Player) =>
	(await ProfileModel.findOne({ userId: p.userId }).lean())?.gems ?? 0;

const rowOf = (referred: Player) =>
	ReferralModel.findOne({ referredSteamId: referred.steamId }).lean();

const rewardRows = (referred: Player, referrer: Player) =>
	LedgerEntryModel.countDocuments({
		reason: { $in: ["referral.referrer", "referral.referred"] },
		userId: { $in: [referred.userId, referrer.userId] },
	});

/** Give the account XP and non-idle play time (idle seconds on top). */
async function play(
	p: Player,
	{ afk = 0, seconds, xp }: { afk?: number; seconds: number; xp: number }
): Promise<void> {
	await ProfileModel.updateOne({ userId: p.userId }, { $set: { score: xp } });
	await GamePlaytimeDayModel.updateOne(
		{ day: new Date().toISOString().slice(0, 10), steamId: p.steamId },
		{
			$set: {
				afk,
				expiresAt: new Date(Date.now() + 40 * DAY),
				total: seconds + afk,
			},
		},
		{ upsert: true }
	);
}

const reachBar = (p: Player) =>
	play(p, { seconds: REFERRAL_MIN_PLAY_SECONDS, xp: BAR_XP });

/** A referrer with a new account that claimed their link. */
async function referral(referrer?: Player) {
	const from = referrer ?? (await makeProfile());
	const referred = await makeProfile();
	const claim = await claimReferral({
		code: from.steamId,
		userId: referred.userId,
	});
	return { claim, referred, referrer: from };
}

/** Rows that already count as paid for a referrer (no accounts behind them). */
async function paidRows(
	referrer: Player,
	count: number,
	fields: Record<string, unknown>
): Promise<void> {
	await ReferralModel.collection.insertMany(
		Array.from({ length: count }, () => {
			seq += 1;
			return {
				createdAt: new Date(),
				referredSteamId: `legacy-${seq}`,
				referrerId: referrer.userId,
				referrerSteamId: referrer.steamId,
				rewardGems: REFERRAL_REWARD_GEMS,
				...fields,
			};
		})
	);
}

describe("claiming", () => {
	test("records a waiting referral and pays nothing", async () => {
		const { claim, referred, referrer } = await referral();
		expect(claim).toMatchObject({
			gems: REFERRAL_REWARD_GEMS,
			paid: false,
			state: "waiting",
		});
		expect(await rowOf(referred)).toMatchObject({ status: "waiting" });
		expect((await rowOf(referred))?.paidAt).toBeUndefined();
		expect(await gemsOf(referrer)).toBe(0);
		expect(await gemsOf(referred)).toBe(0);
		expect(await rewardRows(referred, referrer)).toBe(0);
	});

	test("two accounts that name each other at the same moment: one claim counts", async () => {
		const pairs = await Promise.all(
			Array.from({ length: 5 }, () =>
				Promise.all([makeProfile(), makeProfile()])
			)
		);
		await Promise.all(
			pairs.map(async ([one, two]) => {
				const claims = await Promise.allSettled([
					claimReferral({ code: two.steamId, userId: one.userId }),
					claimReferral({ code: one.steamId, userId: two.userId }),
				]);
				const refused = claims.filter((c) => c.status === "rejected");
				expect(refused).toHaveLength(1);
				expect(refused[0]?.reason).toMatchObject({ code: "SELF_REFERRAL" });
				const rows = await Promise.all([rowOf(one), rowOf(two)]);
				expect(rows.filter(Boolean)).toHaveLength(1);
			})
		);
	});
});

describe("the bar", () => {
	test("level alone or play time alone pays nothing; idle time does not count", async () => {
		const short = await referral();
		await play(short.referred, {
			seconds: REFERRAL_MIN_PLAY_SECONDS - 60,
			xp: BAR_XP,
		});
		const low = await referral();
		await play(low.referred, {
			seconds: REFERRAL_MIN_PLAY_SECONDS,
			xp: BAR_XP - 1,
		});
		const idle = await referral();
		await play(idle.referred, {
			afk: REFERRAL_MIN_PLAY_SECONDS,
			seconds: 600,
			xp: BAR_XP,
		});
		await sweepReferrals();
		for (const r of [short, low, idle]) {
			// biome-ignore lint/performance/noAwaitInLoops: three small cases
			expect(await checkReferralsOf(r.referrer.steamId)).toMatchObject({
				closed: 0,
				paid: 0,
			});
			expect(await rowOf(r.referred)).toMatchObject({ status: "waiting" });
			expect(await gemsOf(r.referrer)).toBe(0);
			expect(await gemsOf(r.referred)).toBe(0);
		}
		// The page shows how far along the referred account is.
		const view = await referralsOverview({
			code: "x",
			steamId: idle.referrer.steamId,
		});
		expect(view.items[0]).toMatchObject({
			progress: {
				level: REFERRAL_MIN_LEVEL,
				minLevel: REFERRAL_MIN_LEVEL,
				minPlaySeconds: REFERRAL_MIN_PLAY_SECONDS,
				playSeconds: 600,
			},
			state: "waiting",
		});
		expect(view.totals).toMatchObject({ paid: 0, waiting: 1 });
	});

	test("both sides are paid once the bar is reached, and only once", async () => {
		const { referred, referrer } = await referral();
		await reachBar(referred);
		expect(await checkReferralsOf(referrer.steamId)).toMatchObject({ paid: 1 });
		expect(await gemsOf(referrer)).toBe(REFERRAL_REWARD_GEMS);
		expect(await gemsOf(referred)).toBe(REFERRAL_REWARD_GEMS);
		const row = await rowOf(referred);
		expect(row?.status).toBe("paid");
		expect(row?.paidAt).toBeInstanceOf(Date);
		// Every later check, from either side or the job, pays nothing more.
		await checkReferralsOf(referrer.steamId);
		await checkReferralsOf(referred.steamId);
		await sweepReferrals();
		expect(await gemsOf(referrer)).toBe(REFERRAL_REWARD_GEMS);
		expect(await gemsOf(referred)).toBe(REFERRAL_REWARD_GEMS);
		expect(await rewardRows(referred, referrer)).toBe(2);
		const ledger = await LedgerEntryModel.find({
			refId: String(row?._id),
			refType: "Referral",
		}).lean();
		expect(ledger.map((l) => l.reason).sort()).toEqual([
			"referral.referred",
			"referral.referrer",
		]);
		const view = await referralsOverview({
			code: "x",
			steamId: referrer.steamId,
		});
		expect(view.items[0]).toMatchObject({ progress: null, state: "paid" });
		expect(view.totals).toMatchObject({
			gemsEarned: REFERRAL_REWARD_GEMS,
			paid: 1,
			paidLast30Days: 1,
			waiting: 0,
		});
		// The referred player sees who invited them.
		const mine = await referralsOverview({
			code: "y",
			steamId: referred.steamId,
		});
		expect(mine.invitedBy).toMatchObject({ state: "paid" });
		expect(mine.items).toEqual([]);
	});

	test("the job and page visits racing pay once", async () => {
		const { referred, referrer } = await referral();
		await reachBar(referred);
		await Promise.all([
			sweepReferrals(),
			checkReferralsOf(referrer.steamId),
			checkReferralsOf(referred.steamId),
			sweepReferrals(),
			checkReferralsOf(referrer.steamId),
		]);
		expect(await gemsOf(referrer)).toBe(REFERRAL_REWARD_GEMS);
		expect(await gemsOf(referred)).toBe(REFERRAL_REWARD_GEMS);
		expect(await rewardRows(referred, referrer)).toBe(2);
		expect((await rowOf(referred))?.status).toBe("paid");
	});

	test("one that fails does not hold up the ones after it (#4056)", async () => {
		const broken = await referral();
		const next = await referral();
		await Promise.all([reachBar(broken.referred), reachBar(next.referred)]);
		await ProfileModel.deleteOne({ userId: broken.referrer.userId });
		expect(await sweepReferrals()).toMatchObject({ failed: 1, paid: 1 });
		expect((await rowOf(broken.referred))?.status).toBe("waiting");
		expect(await gemsOf(broken.referred)).toBe(0);
		expect(await gemsOf(next.referrer)).toBe(REFERRAL_REWARD_GEMS);
		expect(await gemsOf(next.referred)).toBe(REFERRAL_REWARD_GEMS);
		await ReferralModel.deleteOne({ referredSteamId: broken.referred.steamId });
	});

	test("a banned account is not paid", async () => {
		const { referred, referrer } = await referral();
		await reachBar(referred);
		await UserModel.collection.insertOne({
			_id: referred.userId,
			banned: true,
			createdAt: new Date(),
			email: `${referred.steamId}@steam.invalid`,
			name: "banned",
			updatedAt: new Date(),
		});
		await checkReferralsOf(referrer.steamId);
		expect(await gemsOf(referrer)).toBe(0);
		expect((await rowOf(referred))?.status).toBe("waiting");
	});
});

describe("caps", () => {
	test("over the 30 day cap: recorded, nothing paid to either side", async () => {
		const referrer = await makeProfile();
		await paidRows(referrer, REFERRAL_MAX_PAID_PER_30_DAYS, {
			paidAt: new Date(),
			status: "paid",
		});
		const { referred } = await referral(referrer);
		await reachBar(referred);
		expect(await checkReferralsOf(referrer.steamId)).toMatchObject({
			closed: 1,
			paid: 0,
		});
		const row = await rowOf(referred);
		expect(row?.status).toBe("capped");
		expect(row?.paidAt).toBeUndefined();
		expect(await gemsOf(referrer)).toBe(0);
		expect(await gemsOf(referred)).toBe(0);
		const view = await referralsOverview({
			code: "x",
			steamId: referrer.steamId,
		});
		expect(view.items[0]?.state).toBe("capped");
		expect(view.items[0]?.note).toContain("Not counted");
		expect(view.items[0]?.note).toContain("you already had");
		expect(view.totals.notCounted).toBe(1);
		// The player who was invited reads whose limit it was, and hears of it.
		const mine = await referralsOverview({
			code: "y",
			steamId: referred.steamId,
		});
		expect(mine.invitedBy?.note).toContain(
			"the player who invited you already had"
		);
		for (const { userId } of [referrer, referred]) {
			expect(
				// biome-ignore lint/performance/noAwaitInLoops: two small reads
				await NotificationModel.countDocuments({
					recipientId: userId,
					type: "referral.capped",
				})
			).toBe(1);
		}
	});

	test("paid referrals older than 30 days free the monthly cap", async () => {
		const referrer = await makeProfile();
		await paidRows(referrer, REFERRAL_MAX_PAID_PER_30_DAYS, {
			paidAt: new Date(Date.now() - 31 * DAY),
			status: "paid",
		});
		const { referred } = await referral(referrer);
		await reachBar(referred);
		await checkReferralsOf(referrer.steamId);
		expect((await rowOf(referred))?.status).toBe("paid");
		expect(await gemsOf(referrer)).toBe(REFERRAL_REWARD_GEMS);
	});

	test("the total cap counts rows from before the gate", async () => {
		const { referred, referrer } = await referral();
		// No status: paid at sign-up, long ago.
		await paidRows(referrer, REFERRAL_MAX_PAID_TOTAL, {
			createdAt: new Date(Date.now() - 400 * DAY),
		});
		await reachBar(referred);
		await checkReferralsOf(referrer.steamId);
		expect((await rowOf(referred))?.status).toBe("capped");
		expect(await gemsOf(referrer)).toBe(0);
		expect(await gemsOf(referred)).toBe(0);
	});

	test("a claim for a player at the total cap is refused, and another one counts", async () => {
		const full = await makeProfile();
		await paidRows(full, REFERRAL_MAX_PAID_TOTAL, {
			createdAt: new Date(Date.now() - 400 * DAY),
		});
		const referred = await makeProfile();
		await expect(
			claimReferral({ code: full.steamId, userId: referred.userId })
		).rejects.toMatchObject({ code: "REFERRER_FULL", status: 409 });
		expect(await rowOf(referred)).toBeNull();
		expect(
			await NotificationModel.countDocuments({
				recipientId: { $in: [full.userId, referred.userId] },
			})
		).toBe(0);
		const other = await makeProfile();
		expect(
			await claimReferral({ code: other.steamId, userId: referred.userId })
		).toMatchObject({ state: "waiting" });
	});

	test("two referrals qualifying at once can not both take the last slot", async () => {
		const referrer = await makeProfile();
		await paidRows(referrer, REFERRAL_MAX_PAID_PER_30_DAYS - 1, {
			paidAt: new Date(),
			status: "paid",
		});
		const a = await referral(referrer);
		const b = await referral(referrer);
		await Promise.all([reachBar(a.referred), reachBar(b.referred)]);
		await Promise.all([
			checkReferralsOf(a.referred.steamId),
			checkReferralsOf(b.referred.steamId),
		]);
		const states = [
			(await rowOf(a.referred))?.status,
			(await rowOf(b.referred))?.status,
		].sort();
		expect(states).toEqual(["capped", "paid"]);
		expect(await gemsOf(referrer)).toBe(REFERRAL_REWARD_GEMS);
		expect((await gemsOf(a.referred)) + (await gemsOf(b.referred))).toBe(
			REFERRAL_REWARD_GEMS
		);
	});
});

describe("old rows and the deadline", () => {
	test("a row from before the gate is shown as paid and never paid again", async () => {
		const referrer = await makeProfile();
		const referred = await makeProfile();
		const createdAt = new Date(Date.now() - 200 * DAY);
		await ReferralModel.collection.insertOne({
			createdAt,
			referredId: referred.userId,
			referredSteamId: referred.steamId,
			referrerId: referrer.userId,
			referrerSteamId: referrer.steamId,
			rewardGems: REFERRAL_REWARD_GEMS,
		});
		await reachBar(referred);
		await sweepReferrals();
		await checkReferralsOf(referrer.steamId);
		await checkReferralsOf(referred.steamId);
		const row = await rowOf(referred);
		expect(row?.status).toBeUndefined();
		expect(row?.paidAt).toBeUndefined();
		expect(await gemsOf(referrer)).toBe(0);
		expect(await gemsOf(referred)).toBe(0);
		expect(await rewardRows(referred, referrer)).toBe(0);
		const view = await referralsOverview({
			code: "x",
			steamId: referrer.steamId,
		});
		expect(view.items[0]).toMatchObject({
			paidAt: createdAt.toISOString(),
			state: "paid",
		});
		expect(view.totals).toMatchObject({
			gemsEarned: REFERRAL_REWARD_GEMS,
			paid: 1,
		});
	});

	test("a referral that did not reach the bar in time stops counting", async () => {
		const { referred, referrer } = await referral();
		const old = new Date(Date.now() - (REFERRAL_QUALIFY_DAYS + 1) * DAY);
		await ReferralModel.updateOne(
			{ referredSteamId: referred.steamId },
			{ $set: { createdAt: old } }
		);
		expect(await checkReferralsOf(referrer.steamId)).toMatchObject({
			closed: 1,
			paid: 0,
		});
		expect((await rowOf(referred))?.status).toBe("expired");
		// Reaching the bar afterwards changes nothing.
		await reachBar(referred);
		await sweepReferrals();
		await checkReferralsOf(referred.steamId);
		expect(await gemsOf(referrer)).toBe(0);
		expect(await gemsOf(referred)).toBe(0);
		expect((await rowOf(referred))?.status).toBe("expired");
	});
});
