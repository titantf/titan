// Staff alert for new Gems Exchange orders (#186): what the Discord message
// says. How it is sent: discord-feeds/bot.test.ts.
import { describe, expect, test } from "bun:test";

import {
	EXCHANGE_QUEUE_PATH,
	type ExchangeAlertOrder,
	exchangeAlertMessage,
	exchangeAmountText,
} from "./exchange-alert";

const withdrawal: ExchangeAlertOrder = {
	amount: 27,
	id: "6765a1b2c3d4e5f601234567",
	type: "Withdraw Gems",
};

/** A full stored order: the alert must use none of the player's fields. */
const storedOrder = {
	...withdrawal,
	email: "player@example.com",
	name: "Some Player",
	steamId: "76561198000000001",
	tradeUrl:
		"https://steamcommunity.com/tradeoffer/new/?partner=39734273&token=AbCdEf12",
	userId: "6765a1b2c3d4e5f60000beef",
};

describe("exchange alert message", () => {
	test("has the order id, kind, amount and the admin queue link", () => {
		const message = exchangeAlertMessage(withdrawal);
		const text = JSON.stringify(message);
		const [embed] = message.embeds as {
			description: string;
			title: string;
			url: string;
		}[];
		expect(embed?.url.endsWith(EXCHANGE_QUEUE_PATH)).toBe(true);
		expect(embed?.url.startsWith("http")).toBe(true);
		expect(embed?.description).toContain(withdrawal.id);
		expect(embed?.description).toContain("Withdraw Gems");
		expect(embed?.description).toContain("3 Refined Metal");
		expect(embed?.description).toContain(`${EXCHANGE_QUEUE_PATH})`);
		expect(text).not.toContain("@everyone");
		expect(message.allowed_mentions).toEqual({ parse: [] });
	});

	test("carries no personal data even when given a whole order", () => {
		const text = JSON.stringify(exchangeAlertMessage(storedOrder));
		for (const secret of [
			storedOrder.email,
			storedOrder.name,
			storedOrder.steamId,
			storedOrder.userId,
			"steamcommunity.com",
			"partner=",
			"token=",
		]) {
			expect(text).not.toContain(secret);
		}
	});

	test("amount per kind", () => {
		const { id } = withdrawal;
		expect(
			exchangeAmountText({
				amount: 6000,
				id,
				metalRefined: 2,
				type: "Buy Gems",
			})
		).toBe("6,000 gems for 2 Refined Metal");
		expect(
			exchangeAmountText({
				amount: 81_000,
				id,
				metalRefined: 3,
				type: "Buy Credits",
			})
		).toBe("$810.00 credits for 3 Refined Metal");
		expect(exchangeAmountText({ amount: 5, id, type: "Buy Keys" })).toBe(
			"5 keys"
		);
		expect(exchangeAmountText({ amount: 1, id, type: "Buy Keys" })).toBe(
			"1 key"
		);
		expect(exchangeAmountText({ amount: 12, id, type: "Buy Refined" })).toBe(
			"12 Refined Metal"
		);
	});
});
