// Partner XP kept for players without an account (#3925): paid once after the
// player signs up, with the XP that was kept, and nobody else's line changes.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	mongoose,
	PartnerServerModel,
	PartnerXpReportModel,
	ProfileModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { payHeldPartnerXp } from "./held";

setDefaultTimeout(60_000);

const NEW_PLAYER = "76561198000000101";
const STRANGER = "76561198000000102";

beforeAll(async () => {
	await setupGameTests(["PartnerServer", "PartnerXpReport"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function partner() {
	const server = await PartnerServerModel.create({
		keyHash: "0".repeat(64),
		name: "Partner",
	});
	return server._id;
}

let seq = 0;
async function report(
	partnerId: mongoose.Types.ObjectId,
	players: { held: boolean; steamId: string; xp: number }[]
) {
	seq += 1;
	const at = new Date();
	await PartnerXpReportModel.create({
		at,
		from: new Date(at.getTime() - 300_000),
		partnerId,
		players,
		reportId: `report-${seq}`,
		tier: "partner",
		xp: players.reduce((sum, p) => sum + p.xp, 0),
	});
}

async function signUp(steamId: string) {
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({ name: "New player", steamId, userId });
	return userId;
}

const scoreOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }).lean())?.score ?? 0;
const xpPaidOf = async (id: mongoose.Types.ObjectId) =>
	(await PartnerServerModel.findById(id).lean())?.xpPaid;
const heldLines = async (steamId: string) =>
	await PartnerXpReportModel.countDocuments({
		players: { $elemMatch: { held: true, steamId } },
	});

describe("payHeldPartnerXp", () => {
	test("nothing is paid while the player has no account", async () => {
		const id = await partner();
		await report(id, [{ held: true, steamId: NEW_PLAYER, xp: 120 }]);
		expect(await payHeldPartnerXp()).toEqual({ failed: 0, players: 0, xp: 0 });
		expect(await heldLines(NEW_PLAYER)).toBe(1);
	});

	test("after the sign-up all kept XP is paid, once", async () => {
		const [first, second] = [await partner(), await partner()];
		await report(first, [
			{ held: true, steamId: NEW_PLAYER, xp: 120 },
			{ held: true, steamId: STRANGER, xp: 50 },
		]);
		await report(first, [{ held: true, steamId: NEW_PLAYER, xp: 30 }]);
		await report(second, [{ held: true, steamId: NEW_PLAYER, xp: 7 }]);
		// Paid when it came in: not paid again.
		await report(second, [{ held: false, steamId: NEW_PLAYER, xp: 900 }]);
		const userId = await signUp(NEW_PLAYER);

		expect(await payHeldPartnerXp()).toEqual({
			failed: 0,
			players: 1,
			xp: 157,
		});
		expect(await scoreOf(NEW_PLAYER)).toBe(157);
		expect(await xpPaidOf(first)).toBe(150);
		expect(await xpPaidOf(second)).toBe(7);
		expect(await heldLines(NEW_PLAYER)).toBe(0);
		expect(await heldLines(STRANGER)).toBe(1);
		expect(
			await PartnerXpReportModel.countDocuments({
				players: { $elemMatch: { steamId: NEW_PLAYER, userId } },
			})
		).toBe(3);

		expect(await payHeldPartnerXp()).toEqual({ failed: 0, players: 0, xp: 0 });
		expect(await scoreOf(NEW_PLAYER)).toBe(157);
	});

	test("a revoked server's XP is never paid, a paused one's waits", async () => {
		const [revoked, paused] = [await partner(), await partner()];
		await report(revoked, [{ held: true, steamId: NEW_PLAYER, xp: 500 }]);
		await report(paused, [{ held: true, steamId: NEW_PLAYER, xp: 60 }]);
		await PartnerServerModel.updateOne(
			{ _id: revoked },
			{ $set: { status: "revoked" } }
		);
		await PartnerServerModel.updateOne(
			{ _id: paused },
			{ $set: { status: "paused" } }
		);
		await signUp(NEW_PLAYER);
		expect(await payHeldPartnerXp()).toEqual({ failed: 0, players: 0, xp: 0 });

		await PartnerServerModel.updateOne(
			{ _id: paused },
			{ $set: { status: "active" } }
		);
		expect(await payHeldPartnerXp()).toEqual({ failed: 0, players: 1, xp: 60 });
		expect(await scoreOf(NEW_PLAYER)).toBe(60);
		expect(await xpPaidOf(revoked)).toBe(0);
	});

	test("two runs at the same time pay once", async () => {
		const id = await partner();
		await report(id, [{ held: true, steamId: NEW_PLAYER, xp: 40 }]);
		await signUp(NEW_PLAYER);
		const runs = await Promise.all([payHeldPartnerXp(), payHeldPartnerXp()]);
		expect(runs.reduce((sum, r) => sum + r.xp, 0)).toBe(40);
		expect(await scoreOf(NEW_PLAYER)).toBe(40);
		expect(await xpPaidOf(id)).toBe(40);
	});
});
