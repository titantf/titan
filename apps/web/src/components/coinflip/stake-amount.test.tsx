import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { StakeAmount } from "./stake-amount";

const words = (coins: number, cents: number) =>
	renderToStaticMarkup(<StakeAmount cents={cents} coins={coins} />);

describe("StakeAmount", () => {
	test("a game for lucky coins shows lucky coins", () => {
		expect(words(552, 0)).toContain("lucky coins");
	});

	test("a game from before lucky coins shows what its items were worth", () => {
		expect(words(0, 4698)).toContain("credits");
	});

	test("also when its items had no price, never 0 lucky coins", () => {
		const html = words(0, 0);
		expect(html).toContain("credits");
		expect(html).not.toContain("lucky coin");
	});
});
