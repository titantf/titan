// What account deletion does with the open bounties on a player (#3842): who
// placed them gets the credits back, once, and collected ones stay.
//
// Run: bun test src/services/core/account-data/bounties.test.ts
import { expect, setDefaultTimeout, spyOn, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	GameBountyModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} = await import("@hype/db");
const { makePlayer, setupHistoryDb } = await import(
	"../../inventory/history-test-helpers"
);
const { eraseAccount } = await import("./delete");

setDefaultTimeout(60_000);

setupHistoryDb();

type Player = Awaited<ReturnType<typeof makePlayer>>;

const idOf = (player: Player) =>
	new mongoose.Types.ObjectId(String(player.userId));

const erase = (player: Player) =>
	eraseAccount({ steamId: player.steamId, userId: idOf(player) });

const balance = async (player: Player) =>
	(await ProfileModel.findOne({ userId: player.userId }).lean())?.credits;

const place = (
	placer: Player,
	target: Player,
	amountCents: number,
	more: Record<string, unknown> = {}
) =>
	GameBountyModel.create({
		amountCents,
		placedAt: new Date(),
		placerSteamId: placer.steamId,
		placerUserId: idOf(placer),
		status: "open",
		targetSteamId: target.steamId,
		targetUserId: idOf(target),
		...more,
	});

test("the open bounties on a deleted account are paid back once", async () => {
	const gone = await makePlayer("gone", { credits: 0 });
	const placer = await makePlayer("placer", { credits: 1000 });
	const other = await makePlayer("other", { credits: 1000 });
	await place(placer, gone, 1500);
	// Imported from the old site: no user id of the target.
	await place(other, gone, 200, { targetUserId: null });
	await place(placer, other, 700);
	await place(placer, gone, 900, { status: "claimed" });

	const tally = await erase(gone);
	expect(tally.failed).toEqual([]);
	expect(tally.deleted.game_bounties).toBe(2);
	expect(await balance(placer)).toBe(2500);
	expect(await balance(other)).toBe(1200);

	const paid = await LedgerEntryModel.find({
		reason: "casino.bounty.back",
	}).lean();
	expect(paid.map((row) => row.delta).sort((a, b) => a - b)).toEqual([
		200, 1500,
	]);
	const told = await NotificationModel.findOne({
		recipientId: placer.userId,
		type: "casino.bountyBack",
	}).lean();
	expect(told?.message).toContain("$15.00");
	expect(told?.message).not.toContain("gone");

	const left = await GameBountyModel.find().sort({ amountCents: 1 }).lean();
	expect(left.map((row) => [row.amountCents, row.status])).toEqual([
		[700, "open"],
		[900, "claimed"],
	]);

	expect((await erase(gone)).failed).toEqual([]);
	expect(await balance(placer)).toBe(2500);
});

test("a failed refund keeps the bounty and the account for the retry", async () => {
	const gone = await makePlayer("gone", { credits: 0 });
	const placer = await makePlayer("placer", { credits: 0 });
	await place(placer, gone, 300, { targetUserId: null });

	const broken = spyOn(GameBountyModel, "deleteOne").mockImplementation(() => {
		throw new Error("the database is away");
	});
	expect((await erase(gone)).failed).toEqual(["game_bounties"]);
	broken.mockRestore();
	expect(await balance(placer)).toBe(0);
	expect((await GameBountyModel.findOne().lean())?.targetSteamId).toBe(
		gone.steamId
	);

	expect((await erase(gone)).failed).toEqual([]);
	expect(await balance(placer)).toBe(300);
	expect(await GameBountyModel.countDocuments()).toBe(0);
});

test("a bounty of a player who left the site too just ends", async () => {
	const gone = await makePlayer("gone", { credits: 0 });
	const placer = await makePlayer("placer", { credits: 0 });
	await place(placer, gone, 300);
	await ProfileModel.deleteOne({ userId: placer.userId });

	expect((await erase(gone)).failed).toEqual([]);
	expect(await GameBountyModel.countDocuments()).toBe(0);
});
