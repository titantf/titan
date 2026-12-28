import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
	CurrencyAmount,
	CurrencyText,
	withCurrency,
} from "@/components/core/currency-amount";
import {
	currencyWords,
	shortCredits,
	splitCurrency,
} from "@/components/core/currency-words";

describe("currencyWords", () => {
	test("names one and many, and credits as dollars", () => {
		expect(currencyWords("gems", 3000)).toBe("3,000 gems");
		expect(currencyWords("gems", 1)).toBe("1 gem");
		expect(currencyWords("luckycoins", 1)).toBe("1 lucky coin");
		expect(currencyWords("tickets", 20)).toBe("20 reward tickets");
		expect(currencyWords("credits", 450)).toBe("$4.50 credits");
	});

	test("a sum with a fraction is a whole number", () => {
		expect(currencyWords("xp", 5_618_811_888.006)).toBe("5,618,811,888 XP");
	});

	test("splitCurrency finds what currencyWords writes", () => {
		for (const currency of [
			"battlepass-xp",
			"credits",
			"gems",
			"luckycoins",
			"tickets",
			"xp",
		] as const) {
			for (const amount of [0, 1, 99, 1500, 2_500_000]) {
				const words = currencyWords(currency, amount);
				const [figure = ""] = words.split(" ");
				expect(splitCurrency(words)).toEqual([
					{ currency, figure: shortCredits(figure), words },
				]);
			}
		}
	});
});

describe("splitCurrency", () => {
	test("cuts a sentence at each amount", () => {
		expect(splitCurrency("Pays $3.00 credits and 50 XP.")).toEqual([
			"Pays ",
			{ currency: "credits", figure: "$3", words: "$3.00 credits" },
			" and ",
			{ currency: "xp", figure: "50", words: "50 XP" },
			".",
		]);
		expect(splitCurrency("+12.3K gems")).toEqual([
			{ currency: "gems", figure: "+12.3K", words: "+12.3K gems" },
		]);
	});

	test("leaves everything that is no amount of ours alone", () => {
		for (const text of [
			"",
			"Earn gems every day",
			"Bought 5 tickets",
			"600 credits to spend on upgrades",
			"5 gem-cut stones",
			"Pays N×10 gems",
			"$5.00 gems",
		]) {
			expect(splitCurrency(text).join("")).toBe(text);
		}
	});
});

describe("CurrencyAmount", () => {
	const shown = (amount: number) =>
		renderToStaticMarkup(<CurrencyAmount amount={amount} currency="credits" />);

	test("a whole amount drops its cents, the words keep them", () => {
		expect(shown(500)).toContain('<span aria-hidden="true">$5</span>');
		expect(shown(500)).toContain('title="$5.00 credits"');
		expect(shown(450)).toContain('<span aria-hidden="true">$4.50</span>');
		expect(shown(1000)).toContain('<span aria-hidden="true">$10</span>');
	});

	test("a large amount is short, its exact number in the words", () => {
		const html = renderToStaticMarkup(
			<CurrencyAmount amount={12_345} currency="gems" sign="+" />
		);
		expect(html).toContain("12.3K");
		expect(html).toContain('title="+12,345 gems"');
	});

	test("an old price in an <s> has a line through it", () => {
		const html = renderToStaticMarkup(
			<s>
				<CurrencyAmount amount={9999} currency="credits" />
			</s>
		);
		expect(html).toContain("[s_&amp;&gt;span]:line-through");
	});
});

describe("CurrencyText", () => {
	test("draws the icon and keeps the words for screen readers", () => {
		const html = renderToStaticMarkup(
			<CurrencyText>It costs 3,000 gems.</CurrencyText>
		);
		expect(html).toContain("It costs <span");
		expect(html).toContain('title="3,000 gems"');
		expect(html).toContain('<span aria-hidden="true">3,000</span>');
		expect(html).toEndWith("</span>.");
	});

	test("takes the list a loading skeleton makes of its text", () => {
		expect(
			renderToStaticMarkup(<CurrencyText>{["Pays 5 gems."]}</CurrencyText>)
		).toBe(renderToStaticMarkup(<CurrencyText>Pays 5 gems.</CurrencyText>));
	});

	test("withCurrency leaves what is drawn already as it is", () => {
		const drawn = <b>3</b>;
		expect(withCurrency(drawn)).toBe(drawn);
		expect(withCurrency(null)).toBeNull();
	});
});
