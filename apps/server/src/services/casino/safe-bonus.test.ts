// The bonus staff put on the active safe (#382): paid once with the pot, gone
// when the safe ends, and never on the wrong safe.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	GameServerModel,
	LedgerEntryModel,
	mongoose,
	RconCommandModel,
	SAFE_RULES,
	SafeModel,
	ServerLogModel,
} from "@hype/db";

import { syncActivityPosts } from "../social/activity-bridge";
import { sendGlobalLine } from "../social/global-line-sender";
import { ensureActiveSafe, tickSafe, tryCode, unlockedText } from "./safe";
import { tryBatch } from "./safe-batch";
import { safeLoot, safeReportText, setSafeBonus } from "./safe-bonus";
import { currentSafeView } from "./safe-reads";
import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
} from "./test-helpers";

const BONUS = 500_000;
const ADMIN = {
	id: new mongoose.Types.ObjectId(),
	name: "Staff",
	steamId: "76561198000000042",
};

setupTestDb("safe-bonus");
beforeEach(async () => {
	await clearCollections();
	await ServerLogModel.collection.deleteMany({});
});

const activeSafe = async () => {
	const safe = await SafeModel.findById((await ensureActiveSafe())._id)
		.select("+code")
		.lean();
	if (!safe) {
		throw new Error("no safe");
	}
	return safe;
};
const put = (safeId: unknown, bonus = BONUS) =>
	setSafeBonus(ADMIN, { bonus, reason: "Weekend", safeId: String(safeId) });
const said = async () =>
	(await RconCommandModel.find({}).lean()).map((row) => row.command);

describe("the bonus on the safe", () => {
	test("words with and without one", () => {
		expect(safeLoot({ pot: 100_000 })).toBe("$1,000");
		expect(safeLoot({ bonus: 0, pot: 100_000 })).toBe("$1,000");
		expect(safeLoot({ bonus: BONUS, pot: 100_000 })).toBe(
			"$1,000 and a bonus of $5,000"
		);
	});

	test("shows on the safe, in the staff log and on every game server", async () => {
		await GameServerModel.create({ address: "127.0.0.1:27015" });
		const safe = await activeSafe();
		expect((await currentSafeView()).safe.bonus).toBe(0);
		expect(await put(safe._id)).toEqual({
			bonus: BONUS,
			safeNumber: safe.number,
		});
		const view = await currentSafeView();
		expect(view.safe).toMatchObject({ bonus: BONUS, pot: safe.pot });
		const [log] = await ServerLogModel.find({}).lean();
		expect(log?.message).toContain("from $0 to $5,000: Weekend");
		const lines = await said();
		expect(lines.map((line) => line.split(" ")[0]).sort()).toEqual([
			"sm_ga_center",
			"sm_ga_chat",
		]);
		for (const line of lines) {
			expect(line).toContain("a bonus of $5,000 on top of its $1,000");
			expect(line).not.toContain(";");
		}

		// The same amount again is no news; taking it off is.
		await put(safe._id);
		expect(await said()).toHaveLength(2);
		await put(safe._id, 0);
		expect((await said()).at(-1)).toContain("took the bonus off");
		expect((await currentSafeView()).safe.bonus).toBe(0);
	});

	test("is paid once with the pot, and the next safe has none", async () => {
		await GameServerModel.create({ address: "127.0.0.1:27015" });
		const user = await makeUser({ luckycoins: 10 }, "Bo");
		const safe = await activeSafe();
		await put(safe._id);
		await RconCommandModel.deleteMany({});
		const won = await tryCode(user, safe.code, String(safe._id));
		expect(won).toMatchObject({
			message:
				"You have unlocked the 1st safe. You earned $1,000 and a bonus of $5,000",
			pot: SAFE_RULES.basePot,
			result: "unlocked",
		});
		expect((await profileOf(user.id))?.credits).toBe(
			SAFE_RULES.basePot + BONUS
		);
		const paid = await LedgerEntryModel.find({
			currency: "credits",
			userId: user.userId,
		}).lean();
		expect(
			paid.map((row) => [row.reason, row.delta, row.refId]).sort()
		).toEqual([
			["casino.safe.bonus", BONUS, String(safe._id)],
			["casino.safe.unlocked", SAFE_RULES.basePot, String(safe._id)],
		]);
		const view = await currentSafeView();
		expect(view.safe).toMatchObject({ bonus: 0, number: safe.number + 1 });
		expect(view.previous?.bonus).toBe(BONUS);

		await syncActivityPosts();
		expect((await sendGlobalLine()).sent).toBe("safe_unlocked");
		for (const line of await said()) {
			expect(line).toContain("and its $5,000 bonus");
		}
	});

	test("a batch that opens the safe pays it too", async () => {
		const user = await makeUser({ luckycoins: 5 });
		const safe = await activeSafe();
		await put(safe._id);
		const won = await tryBatch(user, { codes: [safe.code] });
		expect(won).toMatchObject({ bonus: BONUS, pot: SAFE_RULES.basePot });
		expect(won.message).toContain("$1,000 and a bonus of $5,000");
		expect((await profileOf(user.id))?.credits).toBe(
			SAFE_RULES.basePot + BONUS
		);
	});

	test("is gone when the safe explodes, and does not make it explode sooner", async () => {
		const safe = await activeSafe();
		await put(safe._id, SAFE_RULES.explodeAt);
		expect((await tickSafe())?.exploded).toBe(false);
		await SafeModel.updateOne(
			{ _id: safe._id },
			{ $set: { pot: SAFE_RULES.explodeAt - 1000 } }
		);
		expect((await tickSafe())?.exploded).toBe(true);
		expect((await currentSafeView()).safe.bonus).toBe(0);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "casino.safe.bonus" })
		).toBe(0);
	});

	test("an ended safe takes none, and the next safe does not get it", async () => {
		const user = await makeUser({ luckycoins: 5 });
		const safe = await activeSafe();
		await tryCode(user, safe.code);
		expect(await codeOf(put(safe._id))).toBe("SAFE_CHANGED");
		expect(await ServerLogModel.countDocuments({})).toBe(0);
		expect((await currentSafeView()).safe.bonus).toBe(0);
	});

	test("set while the safe is cracked: paid, or refused, never lost", async () => {
		const outcomes: string[] = [];
		for (let round = 0; round < 6; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one safe after the other
			const user = await makeUser({ luckycoins: 5 });
			const safe = await activeSafe();
			const [set, cracked] = await Promise.all([
				codeOf(put(safe._id)),
				codeOf(tryCode(user, safe.code, String(safe._id))),
			]);
			expect(cracked).toBe("OK");
			outcomes.push(set);
			expect((await profileOf(user.id))?.credits).toBe(
				SAFE_RULES.basePot + (set === "OK" ? BONUS : 0)
			);
			expect((await currentSafeView()).safe.bonus).toBe(0);
		}
		expect(
			outcomes.every((code) => code === "OK" || code === "SAFE_CHANGED")
		).toBe(true);
	});
});

test("the daily report in Discord counts one attempt as one", () => {
	const safe = { bonus: 0, number: 3, pot: 100_000 };
	const start = `The 3rd safe currently has ${safeLoot(safe)} with a total of`;
	expect(safeReportText({ ...safe, attemptCount: 1 })).toBe(
		`${start} 1 unlock attempt.`
	);
	expect(safeReportText({ ...safe, attemptCount: 1204 })).toBe(
		`${start} 1,204 unlock attempts.`
	);
});

test("the Discord line shows a player's name as it is written", () => {
	const won = { bonus: 0, number: 3, pot: 100_000 };
	expect(unlockedText("Bravo", won)).toBe(
		`Bravo has unlocked the 3rd safe containing ${safeLoot(won)}!`
	);
	expect(unlockedText("_x_*Pro*", won)).toStartWith(
		"\\_x\\_\\*Pro\\* has unlocked"
	);
});
