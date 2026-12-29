/// <reference types="bun" />
import { expect, test } from "bun:test";

import { TAP_AREA } from "@/lib/tap-area";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import type { Perk } from "./plus-perks";
import { PerkGrid } from "./plus-showcase";

const TRY = /<button[^>]*>/;
const PAGE = /<a[^>]*href="\/theme"[^>]*>/;

const perk = (title: string): Perk => ({
	art: "/art/tf2/name-tag.webp",
	description: "What it does.",
	rarity: "rare",
	title,
});

test("Try it and the link to a perk's page are finger-sized on a phone", () => {
	const html = renderWithSwitches(
		<PerkGrid
			onTry={() => undefined}
			perks={[perk("Custom tag"), perk("Your own theme")]}
			tryable={new Set(["Custom tag"])}
		/>,
		null
	);
	expect(html.match(TRY)?.[0]).toContain(TAP_AREA);
	expect(html.match(PAGE)?.[0]).toContain(TAP_AREA);
});
