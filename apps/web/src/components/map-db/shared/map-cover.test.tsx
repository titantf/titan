/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { MapShot } from "@hype/contracts/maps";
import { renderToStaticMarkup } from "react-dom/server";

import { MapCover } from "./map-cover";

const cover = (url: string, phonePx?: number) =>
	renderToStaticMarkup(
		<MapCover
			chip={false}
			mode="pl"
			phonePx={phonePx}
			shot={{ height: 1080, url, width: 1920 } as MapShot}
			title="Upward"
		/>
	);

describe("a map's cover (#1459)", () => {
	const shot = "https://media.titan.tf/maps/pl_upward/0a1b/a-9f.webp";
	const at = (width: number) =>
		`/img/v1/${width}/media/maps/pl_upward/0a1b/a-9f.webp.webp`;

	test("a card has smaller copies for phones", () => {
		const html = cover(shot, 240);
		expect(html).toContain(
			`<source media="(max-width: 480px)" srcSet="${at(256)} 1x, ${at(512)} 2x"/>`
		);
		expect(html).toContain(`srcSet="${at(512)} 1x, ${at(1024)} 2x"`);
	});

	test("a cover that is wide on phones too has one set", () => {
		expect(cover(shot)).not.toContain("<source");
	});

	test("without a picture the title shrinks to its longest word", () => {
		const html = renderToStaticMarkup(
			<MapCover chip={false} mode="mvm" shot={null} title="Ghost Town" />
		);
		expect(html).toContain("--longest:5");
		expect(html).toContain("Ghost Town");
	});

	test("a picture from another place has no copies", () => {
		const html = cover("https://example.com/a.webp", 240);
		expect(html).not.toContain("<source");
		expect(html).toContain('src="https://example.com/a.webp"');
	});
});
