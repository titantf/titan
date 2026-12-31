/// <reference types="bun" />

// A drawn card stays out of the page's HTML (#1459): its still picture is there.
import { expect, test } from "bun:test";
import { sleep } from "bun";
import { renderToStaticMarkup } from "react-dom/server";

import { ItemImg } from "../item-image";

const PASS = "images/items/titanplus_accesspass.png";

const tile = (priority: boolean, size?: number) =>
	renderToStaticMarkup(
		<ItemImg
			alt="Access Pass"
			image={PASS}
			preview={false}
			priority={priority}
			size={size}
		/>
	);

test("a tile sends the still in the card's pose, not its drawing", () => {
	const html = tile(false);
	expect(html).toContain('alt="Access Pass"');
	expect(html).toContain("/art/brand-cards/titan-plus-pass.png.webp");
	expect(html).toContain("rotateY(-16deg)");
	expect(html).not.toContain("<svg");
});

test("a card with no still sends its name", () => {
	const html = renderToStaticMarkup(
		<ItemImg
			alt="$30 Gift Card"
			image="images/items/giftcards.png"
			preview={false}
		/>
	);
	expect(html).toContain("$30 Gift Card");
	expect(html).not.toContain("<img");
	expect(html).not.toContain("<svg");
});

test("a small tile sends a small still picture, not the drawing", () => {
	const html = tile(false, 48);
	expect(html).toContain("<img");
	expect(html).toContain("/art/brand-cards/titan-plus-pass.png.webp");
	expect(html).not.toContain("<svg");
});

test("a tile that comes first asks for its still early, and stays a still", async () => {
	await import("./brand-card");
	tile(true);
	await sleep(0);
	const html = tile(true);
	expect(html).toContain("/art/brand-cards/titan-plus-pass.png.webp");
	expect(html).toContain('loading="eager"');
	expect(html).not.toContain("<svg");
});

test("the card a page is about is drawn with the HTML", async () => {
	// The first one loads the code of the card; the next ones have it.
	await import("./brand-card");
	tile(true, 320);
	await sleep(0);
	const html = tile(true, 320);
	expect(html).toContain("<svg");
	expect(html).toContain("Access Pass");
});
