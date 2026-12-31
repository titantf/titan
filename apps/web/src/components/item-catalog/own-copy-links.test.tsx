/// <reference types="bun" />
// "Your pets" on the page of a species and "Your copies" on the page of a
// weapon (#6056): a press opens the window of that copy. `?item=` asks for a
// kind of item, so a copy's own id found nothing there.
import { expect, test } from "bun:test";
import type { OwnPet } from "@hype/contracts/pets/api";
import type { PetDexMineResponse } from "@hype/contracts/pets/dex";
import type { WeaponDexMineResponse } from "@hype/contracts/weapons/dex";
import { QueryClientProvider } from "@tanstack/react-query";

import { createQueryClient } from "@/components/providers";
import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";
import type { Me } from "@/lib/types";

import { OwnPetsPanel } from "../pets/petdex/own-copies";
import { OwnWeapons } from "../weapons/weapon-page/own-weapons";

const COPY = "6b2e211bc25f33e1da4fdc5a";
const KIND = "6b2e211bc25f33e1da4fdc59";

const SEAL = {
	colour: "",
	effect: "",
	id: COPY,
	item: { image: "", itemId: KIND, name: "Seal", quality: "Rare" },
	level: 4,
	name: "Rex",
	perks: [],
	rarity: "Rare",
	serial: null,
	speciesName: "Seal",
	stats: { attack: 60, defence: 48, health: 52 },
	title: null,
	unusual: null,
} as unknown as OwnPet;

const LINK = `href="/inventory/me?inspect=${COPY}"`;

test("a pet on the page of its species opens its own window", () => {
	const mine: PetDexMineResponse = { pets: [SEAL], total: 1 };
	const page = renderWithSwitches(
		<OwnPetsPanel {...mine} name="Seal" out={0} />,
		allSwitches(true)
	);
	expect(page).toContain(LINK);
	expect(page).not.toContain("?item=");
});

test("a copy on the page of its weapon opens its own window", () => {
	const client = createQueryClient({
		me: { user: { id: "u1" } } as unknown as Me,
		switches: allSwitches(true),
	});
	const mine: WeaponDexMineResponse = {
		total: 1,
		weapons: [
			{
				id: COPY,
				image: null,
				rarity: "Rare",
				serial: null,
				tier: null,
				title: "Rapid Rocket Launcher",
			},
		],
	};
	client.setQueryData(["weapons", "dex", "rocket-launcher", "mine"], mine);
	const page = renderWithSwitches(
		<QueryClientProvider client={client}>
			<OwnWeapons name="Rocket Launcher" slug="rocket-launcher" />
		</QueryClientProvider>,
		allSwitches(true)
	);
	expect(page).toContain(LINK);
	expect(page).not.toContain("?item=");
});
