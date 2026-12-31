// What account deletion does with the players somebody invited (#5713): a new
// player who still waits for the reward is told and can name another player.
//
// Run: bun test src/services/core/account-data/referrals.test.ts
import { expect, setDefaultTimeout, spyOn, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	mongoose,
	NotificationModel,
	ProfileModel,
	ReferralModel,
	ServerConnectModel,
} = await import("@hype/db");
const { makePlayer, setupHistoryDb } = await import(
	"../../inventory/history-test-helpers"
);
const { referralsOverview } = await import("../referral-view");
const { claimReferral } = await import("../referrals");
const { eraseAccount } = await import("./delete");

setDefaultTimeout(60_000);

setupHistoryDb();

type Player = Awaited<ReturnType<typeof makePlayer>>;

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

const erase = (player: Player) =>
	eraseAccount({
		steamId: player.steamId,
		userId: new mongoose.Types.ObjectId(String(player.userId)),
	});

/** A player whose first game was `days` ago and who named `inviter` that day. */
async function invited(name: string, inviter: Player, days: number) {
	const player = await makePlayer(name);
	const at = daysAgo(days);
	await claimReferral({
		code: inviter.steamId,
		now: at,
		userId: player.userId,
	});
	await ServerConnectModel.collection.insertOne({
		createdAt: at,
		steamId: player.steamId,
	} as never);
	return player;
}

const rowOf = ({ steamId }: Player) =>
	ReferralModel.findOne({ referredSteamId: steamId }).lean();

const viewOf = ({ steamId }: Player) =>
	referralsOverview({ code: steamId, steamId });

async function claim(player: Player, inviter: Player): Promise<string> {
	try {
		const { state } = await claimReferral({
			code: inviter.steamId,
			userId: player.userId,
		});
		return state;
	} catch (error) {
		return (error as { code: string }).code;
	}
}

test("a waiting player is told once and names another player", async () => {
	const gone = await makePlayer("gone");
	const other = await makePlayer("other");
	const third = await makePlayer("third");
	const waiting = await invited("waiting", gone, 12);
	const before = await rowOf(waiting);
	// Too old to say it a first time, and it was said already.
	expect(await claim(waiting, other)).toBe("NOT_NEW_ACCOUNT");
	expect((await viewOf(waiting)).nameAgainUntil).toBeNull();

	expect((await erase(gone)).failed).toEqual([]);
	expect((await erase(gone)).failed).toEqual([]);
	const left = await rowOf(waiting);
	expect(left).toMatchObject({ referrerSteamId: "", status: "reopened" });
	expect(left?.referrerId).toBeUndefined();
	const told = await NotificationModel.find({
		recipientId: waiting.userId,
		type: "referral.reopened",
	}).lean();
	expect(told).toHaveLength(1);
	expect(told[0]?.message).toContain("within 18 days");
	const view = await viewOf(waiting);
	expect(view.invitedBy).toBeNull();
	expect(view.nameAgainUntil).toBe(
		new Date(Number(before?.createdAt) + 30 * DAY).toISOString()
	);

	expect(await claim(waiting, other)).toBe("waiting");
	const now = await rowOf(waiting);
	// The same row, so one reward at most, and no new 30 days.
	expect(String(now?._id)).toBe(String(before?._id));
	expect(now?.createdAt).toEqual(before?.createdAt as Date);
	expect(now).toMatchObject({
		referrerSteamId: other.steamId,
		status: "waiting",
	});
	expect(String(now?.referrerId)).toBe(String(other.userId));
	expect(await viewOf(waiting)).toMatchObject({
		invitedBy: { state: "waiting", user: { steamId: other.steamId } },
		nameAgainUntil: null,
	});
	expect((await viewOf(other)).totals.waiting).toBe(1);
	expect(await claim(waiting, third)).toBe("NOT_NEW_ACCOUNT");
});

test("a referral that is over goes with the account", async () => {
	const gone = await makePlayer("gone");
	const other = await makePlayer("other");
	const late = await invited("late", gone, 31);
	const paid = await invited("paid", gone, 12);
	await ReferralModel.updateOne(
		{ referredSteamId: paid.steamId },
		{ $set: { paidAt: new Date(), status: "paid" } }
	);
	expect((await erase(gone)).failed).toEqual([]);
	expect(await ReferralModel.countDocuments()).toBe(0);
	expect(
		await NotificationModel.countDocuments({ type: "referral.reopened" })
	).toBe(0);
	expect(await claim(late, other)).toBe("NOT_NEW_ACCOUNT");
	expect(await claim(paid, other)).toBe("NOT_NEW_ACCOUNT");
});

test("a reopened referral ends with its 30 days, or with the new player", async () => {
	const gone = await makePlayer("gone");
	const other = await makePlayer("other");
	const slow = await invited("slow", gone, 12);
	const leaver = await invited("leaver", gone, 12);
	await erase(gone);
	await ReferralModel.collection.updateOne(
		{ referredSteamId: slow.steamId },
		{ $set: { createdAt: daysAgo(31) } }
	);
	expect((await viewOf(slow)).nameAgainUntil).toBeNull();
	expect(await claim(slow, other)).toBe("NOT_NEW_ACCOUNT");

	await erase(leaver);
	expect(await rowOf(leaver)).toBeNull();
});

test("a failed step keeps the referral and the account for the retry", async () => {
	const gone = await makePlayer("gone");
	const waiting = await invited("waiting", gone, 2);
	const broken = spyOn(ReferralModel, "updateOne").mockImplementation(() => {
		throw new Error("the database is away");
	});
	expect((await erase(gone)).failed).toEqual(["referrals"]);
	broken.mockRestore();
	expect((await rowOf(waiting))?.status).toBe("waiting");
	expect(await ProfileModel.countDocuments({ userId: gone.userId })).toBe(1);

	expect((await erase(gone)).failed).toEqual([]);
	expect((await rowOf(waiting))?.status).toBe("reopened");
});
