/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { CoinAccount } from "./week";
import {
	cardStamps,
	claimCoin,
	claimStatus,
	dayKey,
	daysBetween,
	formatCountdown,
	MAX_COINS,
	missedDays,
	NEW_ACCOUNT,
	nextResetAt,
	playStatus,
	spendCoin,
	WEEK_SIZE,
} from "./week";

const DAY = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;

/** Claims on each given day of November, in order (the coin is played each day). */
function claimOn(days: number[]): CoinAccount {
	let account = NEW_ACCOUNT;
	for (const day of days) {
		const out = claimCoin(account, DAY(day));
		if (!out) {
			throw new Error(`claim refused on day ${day}`);
		}
		account = { ...out.account, coins: 0 };
	}
	return account;
}

describe("the game day", () => {
	test("is the UTC date and resets at 00:00 UTC", () => {
		const now = Date.UTC(2026, 10, 30, 16, 48);
		expect(dayKey(now)).toBe("2026-11-30");
		expect(nextResetAt(now)).toBe(Date.UTC(2026, 11, 1));
		expect(dayKey(nextResetAt(now))).toBe("2026-12-01");
		expect(daysBetween("2026-11-28", "2026-12-01")).toBe(3);
	});
});

describe("claiming the daily coin", () => {
	test("one coin and one stamp a day", () => {
		const first = claimCoin(NEW_ACCOUNT, DAY(1));
		expect(first?.account.coins).toBe(1);
		expect(first?.stamp).toBe(1);
		expect(first?.account.daysInRow).toBe(1);
		expect(first && claimStatus(first.account, DAY(1))).toBe("claimed");
		expect(first && claimCoin(first.account, DAY(1))).toBeNull();
	});

	test("a missed day keeps every stamp; only days in a row starts again", () => {
		const account = claimOn([1, 2, 3]);
		expect(account.daysInRow).toBe(3);
		expect(missedDays(account, DAY(4))).toBe(0);
		expect(missedDays(account, DAY(6))).toBe(2);
		const back = claimCoin({ ...account, coins: 0 }, DAY(6));
		expect(back?.stamp).toBe(4);
		expect(back?.account.stamps).toEqual([DAY(1), DAY(2), DAY(3), DAY(6)]);
		expect(back?.account.daysInRow).toBe(1);
		expect(back?.weekComplete).toBe(false);
	});

	test("the 7th stamp completes the week, with or without gaps", () => {
		const six = claimOn([1, 2, 5, 6, 9, 10]);
		const seventh = claimCoin({ ...six, coins: 0 }, DAY(14));
		expect(seventh?.stamp).toBe(WEEK_SIZE);
		expect(seventh?.weekComplete).toBe(true);
		expect(seventh?.account.weeksCompleted).toBe(1);
	});

	test("a full card stays up that day, then a new card starts", () => {
		const full = claimOn([1, 2, 3, 4, 5, 6, 7]);
		expect(cardStamps(full, DAY(7))).toHaveLength(WEEK_SIZE);
		expect(cardStamps(full, DAY(8))).toEqual([]);
		const next = claimCoin({ ...full, coins: 0 }, DAY(8));
		expect(next?.stamp).toBe(1);
		expect(next?.weekComplete).toBe(false);
		expect(next?.account.weeksCompleted).toBe(1);
		expect(next?.account.daysInRow).toBe(8);
	});

	test("the pocket holds 3: play one before claiming a 4th", () => {
		const full = { ...claimOn([1]), coins: MAX_COINS };
		expect(claimStatus(full, DAY(2))).toBe("pocket-full");
		expect(claimCoin(full, DAY(2))).toBeNull();
		const spent = spendCoin(full, "supply-drop", DAY(2));
		expect(spent && claimStatus(spent, DAY(2))).toBe("ready");
	});
});

describe("spending a coin", () => {
	const account = { ...claimOn([1]), coins: 2 };

	test("one coin is one play, and each game once a day", () => {
		const played = spendCoin(account, "supply-drop", DAY(1));
		expect(played?.coins).toBe(1);
		expect(played && playStatus(played, "supply-drop", DAY(1))).toBe(
			"played-today"
		);
		expect(played && spendCoin(played, "supply-drop", DAY(1))).toBeNull();
		expect(played && playStatus(played, "payload-push", DAY(1))).toBe("ok");
	});

	test("no coin, no play", () => {
		const empty = { ...account, coins: 0 };
		expect(playStatus(empty, "locker-match", DAY(1))).toBe("no-coin");
		expect(spendCoin(empty, "locker-match", DAY(1))).toBeNull();
	});

	test("a saved coin plays the same game again the next day", () => {
		const played = spendCoin(account, "supply-drop", DAY(1));
		expect(played && playStatus(played, "supply-drop", DAY(2))).toBe("ok");
		const again = played && spendCoin(played, "supply-drop", DAY(2));
		expect(again?.playedGames).toEqual(["supply-drop"]);
		expect(again?.coins).toBe(0);
	});
});

describe("formatCountdown", () => {
	test("hours and minutes, rounded up to the minute", () => {
		const min = 60_000;
		expect(formatCountdown(7 * 60 * min + 12 * min)).toBe("7 h 12 min");
		expect(formatCountdown(7 * 60 * min + 11 * min + 1)).toBe("7 h 12 min");
		expect(formatCountdown(3 * 60 * min)).toBe("3 h");
		expect(formatCountdown(45 * min)).toBe("45 min");
		expect(formatCountdown(59 * min + 1)).toBe("1 h");
		expect(formatCountdown(30_000)).toBe("under a minute");
		expect(formatCountdown(-5)).toBe("under a minute");
	});
});
