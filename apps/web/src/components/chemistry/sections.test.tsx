/// <reference types="bun" />
import { expect, test } from "bun:test";
import type { ChemistrySetView } from "@hype/contracts/chemistry";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { UnopenedSets } from "./sections";

const NAME = "Dispenser Music: Kiyoshi Hikawa - Genkai Toppa x Survivor";
const TITLE = /<p class="([^"]*)"><span[^>]*>Divine<\/span> Chemistry Set: /;

const def = (name: string, quality: string) => ({
	description: "",
	function: "",
	image: "/music.png",
	itemId: "6b17c15cc0fdef37b62cd290",
	legacyId: null,
	limited: false,
	name,
	price: 0,
	quality,
	sale: 0,
	type: "Dispenser Music",
});

const SET: ChemistrySetView = {
	blocked: null,
	copiesNeeded: 200,
	inventoryId: "6b17c15cc0fdef37b62cd291",
	rarity: "Divine",
	set: def(`Divine Chemistry Set: ${NAME}`, "Divine"),
	target: def(NAME, "Rare"),
};

test("an unopened set shows the whole name of the item it makes", () => {
	const html = renderToStaticMarkup(
		<QueryClientProvider client={createQueryClient({ me: null })}>
			<UnopenedSets sets={[SET]} />
		</QueryClientProvider>
	);
	const title = TITLE.exec(html)?.[1];
	expect(title).toContain("break-words");
	expect(title).not.toContain("truncate");
	expect(html).toContain(NAME);
	expect(html).toContain("Start this set");
});
