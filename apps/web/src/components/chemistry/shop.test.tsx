/// <reference types="bun" />
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { SetLabel } from "./shop";

const ONE_SPAN =
	/<span class="leading-snug">Buy a .*>: pick the item it names<\/span>$/;

test("the label of the set shop is one sentence, not parts with gaps", () => {
	expect(renderToStaticMarkup(<SetLabel />)).toMatch(ONE_SPAN);
});
