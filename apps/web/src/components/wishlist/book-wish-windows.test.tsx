/// <reference types="bun" />
// The windows of a friend's book load after the page (#4987).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { BookWishWindows } from "./book-wish-windows";
import type { WishAct } from "./wish-windows";

const PRESSED: WishAct = {
	kind: "gift",
	wish: {
		item: { id: "sword", image: "", name: "Sword", quality: "Epic" },
		mine: null,
		shop: { currency: "gems", price: 1200, sale: 0, salePrice: 1200 },
	},
};

const draw = (act: WishAct | null) =>
	renderToStaticMarkup(
		<BookWishWindows
			act={act}
			onAct={() => undefined}
			player={{ avatar: null, id: "p", name: "Ann", steamId: "1" }}
		/>
	);

test("a book nobody pressed anything in does not wait for the windows", () => {
	expect(draw(null)).toBe("");
});

test("a press before their code is there says that it opens", () => {
	expect(draw(PRESSED)).toContain("Opening");
});
