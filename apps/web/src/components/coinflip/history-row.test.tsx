/// <reference types="bun" />
import { expect, test } from "bun:test";
import type { Route } from "next";
import { renderToStaticMarkup } from "react-dom/server";
import { HistoryRow } from "./history-row";

const AMOUNT_AT_THE_END = /<div class="justify-self-end [^"]*">\$0<\/div>/;

test("a short amount ends in line with the time under it", () => {
	const html = renderToStaticMarkup(
		<HistoryRow
			amount="$0"
			hash="abc"
			hashHref={"/arcade/coinflips/fair" as Route}
			name="Coinflip #1"
			time="3 years ago"
			winner="Player"
		/>
	);
	expect(html).toMatch(AMOUNT_AT_THE_END);
});
