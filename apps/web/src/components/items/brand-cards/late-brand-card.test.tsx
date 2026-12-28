/// <reference types="bun" />

// A drawn card stays out of the page's HTML until its tile is near the screen
// (#1459): only its name is there.
import { expect, test } from "bun:test";
import { sleep } from "bun";
import { renderToStaticMarkup } from "react-dom/server";

import { ItemImg } from "../item-image";

const PASS = "images/items/titanplus_accesspass.png";

const tile = (priority: boolean) =>
	renderToStaticMarkup(
		<ItemImg
			alt="Access Pass"
			image={PASS}
			preview={false}
			priority={priority}
		/>
	);

test("a tile sends the card's name, not its drawing", () => {
	const html = tile(false);
	expect(html).toContain("Access Pass");
	expect(html).not.toContain("<svg");
});

test("the card a page is about is drawn with the HTML", async () => {
	// The first one loads the code of the card; the next ones have it.
	await import("./brand-card");
	tile(true);
	await sleep(0);
	const html = tile(true);
	expect(html).toContain("<svg");
	expect(html).toContain("Access Pass");
});
