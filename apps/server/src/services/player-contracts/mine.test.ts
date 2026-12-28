// "My contracts": the list shows the newest 50, the totals and the open count
// cover every contract of the author (#3926).
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { mongoose, PlayerContractModel } from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { myPlayerContracts } from "./read";
import { makeProfile } from "./test-helpers";

setDefaultTimeout(60_000);

beforeAll(async () => {
	await setupGameTests(["PlayerContract", "PlayerContractAuthor"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const HOUR_MS = 3_600_000;

/** A contract row as an ended one leaves it, `age` hours old. */
const row = (
	author: { steamId: string; userId: mongoose.Types.ObjectId },
	age: number,
	over: {
		completions?: number;
		escrowCents?: number;
		feeRefundedCents?: number;
		paidCents?: number;
		refundedCents?: number;
		status?: "live";
	} = {}
) => ({
	authorId: author.userId,
	authorSteamId: author.steamId,
	completions: 2,
	contractId: new mongoose.Types.ObjectId(),
	createdAt: new Date(Date.now() - age * HOUR_MS),
	durationDays: 7,
	escrowCents: 0,
	feeCents: 600,
	feeRefundedCents: 100,
	name: `Contract ${age}`,
	paidCents: 4000,
	poolCents: 6000,
	refundedCents: 2000,
	rewardCents: 2000,
	runLimitHours: 24,
	slots: 3,
	status: "ended" as const,
	...over,
});

describe("my contracts", () => {
	test("the totals and the open count go past the 50 listed", async () => {
		const author = await makeProfile();
		const other = await makeProfile();
		await PlayerContractModel.insertMany([
			...Array.from({ length: 59 }, (_, i) => row(author, i + 1)),
			// The oldest one is still open.
			row(author, 60, {
				completions: 0,
				escrowCents: 6000,
				feeRefundedCents: 0,
				paidCents: 0,
				refundedCents: 0,
				status: "live",
			}),
			row(other, 1),
		]);
		const mine = await myPlayerContracts(String(author.userId));
		expect(mine.items).toHaveLength(50);
		expect(mine.items[0]?.name).toBe("Contract 1");
		expect(mine.author.openCount).toBe(1);
		expect(mine.stats).toEqual({
			completions: 118,
			feesCents: 59 * 500 + 600,
			fundedCents: 60 * 6000,
			paidCents: 59 * 4000,
			refundedCents: 59 * 2000,
		});
	});

	test("an author without contracts has zeros", async () => {
		const author = await makeProfile();
		const mine = await myPlayerContracts(String(author.userId));
		expect(mine.items).toEqual([]);
		expect(mine.author.openCount).toBe(0);
		expect(mine.stats).toEqual({
			completions: 0,
			feesCents: 0,
			fundedCents: 0,
			paidCents: 0,
			refundedCents: 0,
		});
	});
});
