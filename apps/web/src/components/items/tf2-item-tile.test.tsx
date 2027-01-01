/// <reference types="bun" />
// The one tile of a TF2 item (#1621): an icon of the TF2 catalog opens the
// item preview card, a picture address is drawn as it is.
import { expect, test } from "bun:test";
import type { ReactNode } from "react";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { Tf2ItemTile } from "./tf2-item-tile";

const HOVER = "data-item-hover";
const ICON = "backpack/player/items/scout/bonk_helmet";
const PICTURE = "https://example.com/night-owl-scattergun.png";

const draw = (tile: ReactNode) => renderWithSwitches(tile, allSwitches(true));

test("an item of the catalog opens the preview card", () => {
	const html = draw(<Tf2ItemTile icon={ICON} name="Bonk Helm" />);
	expect(html).toContain(`${ICON}.webp`);
	expect(html).toContain(HOVER);
	expect(html).not.toContain("title=");
});

test("without a name the icon is only a picture", () => {
	const html = draw(<Tf2ItemTile icon={ICON} />);
	expect(html).toContain(`${ICON}.webp`);
	expect(html).not.toContain(HOVER);
});

test("a picture address is drawn as it is, with the name as its title", () => {
	const html = draw(<Tf2ItemTile name="Night Owl" src={PICTURE} />);
	expect(html).toContain(`src="${PICTURE}"`);
	expect(html).toContain('title="Night Owl"');
	expect(html).not.toContain(HOVER);
});

test("only the large picture of a page loads before the rest (#1459)", () => {
	expect(draw(<Tf2ItemTile src={PICTURE} />)).toContain('loading="lazy"');
	const first = draw(<Tf2ItemTile priority src={PICTURE} />);
	expect(first).toContain('loading="eager"');
	expect(first.toLowerCase()).toContain('fetchpriority="high"');
});

test("an item without a picture shows the default picture", () => {
	const html = draw(<Tf2ItemTile name="Unknown Hat" src="" />);
	expect(html).toContain("data-no-picture");
	expect(html).not.toContain('src=""');
});

test("a paint, a count and the place's own mark are on the tile", () => {
	const html = draw(
		<Tf2ItemTile badge="TF2" paint={0xe7_b5_3b} quantity={3} src={PICTURE} />
	);
	expect(html).toContain('data-paint="#e7b53b"');
	expect(html).toContain("3x");
	expect(html).toContain("TF2");
	expect(draw(<Tf2ItemTile src={PICTURE} />)).not.toContain("1x");
});

test("a killstreak and spells each have a mark, an effect the purple border", () => {
	const look = {
		effect: "Hot",
		killstreak: true,
		spells: ["Exorcism", "Squash Rockets"],
	};
	const marks = (html: string) =>
		[...html.matchAll(/data-mark="(\w+)"/g)].map(([, id]) => id);
	const unusual = draw(<Tf2ItemTile icon={ICON} look={look} />);
	expect(marks(unusual)).toEqual(["killstreak", "spells"]);
	expect(unusual).toContain("data-unusual");
	const plain = draw(<Tf2ItemTile icon={ICON} look={{}} />);
	expect(marks(plain)).toEqual([]);
	expect(plain).not.toContain("data-unusual");
	const painted = draw(
		<Tf2ItemTile icon={ICON} look={look} paint={0xe7_b5_3b} small />
	);
	expect(marks(painted)).toEqual([]);
	expect(painted).toContain("data-unusual");
	expect(painted).toContain('data-paint="#e7b53b"');
});
