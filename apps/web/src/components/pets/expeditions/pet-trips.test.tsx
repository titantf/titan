/// <reference types="bun" />
// Pets that are out or back, around the site (#6995): the rows on other pages
// and Collect on the notification.
import { describe, expect, test } from "bun:test";
import {
	EXPEDITION_BACK_NOTICE,
	expeditionBackHref,
	expeditionBackTrip,
} from "@hype/contracts/pets/expeditions";
import type {
	Expedition,
	ExpeditionsResponse,
} from "@hype/contracts/pets/expeditions-api";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";
import { allSwitches } from "@/lib/testing/render-with-switches";
import type { Me } from "@/lib/types";

import { EXPEDITIONS_KEY } from "./expeditions-api";
import { PetTripsList } from "./pet-trips-list";
import { TripBackAnswer } from "./trip-back-answer";

const NOW = "2026-12-28T13:00:00.000Z";

const OUT: Expedition = {
	chancePct: 65,
	events: [],
	hours: 4,
	id: "6b17c15cc0fdef37b62c0001",
	leftAt: "2026-12-28T12:00:00.000Z",
	pets: [
		{
			colour: "",
			effect: "",
			gender: "female",
			generation: 1,
			name: "Rex",
			rarity: "Rare",
			serial: 7,
			size: 100,
			skin: 0,
			species: 1,
			speciesName: "Seal",
			unusual: null,
		},
	],
	place: "ctf_2fort",
	playedMinutes: 0,
	result: null,
	returnsAt: "2026-12-28T16:00:00.000Z",
};
const BACK: Expedition = {
	...OUT,
	id: "6b17c15cc0fdef37b62c0002",
	result: { credits: 480, items: [], log: [], success: true, xp: 80 },
};

function html(node: ReactNode, trips: Expedition[]) {
	const client = createQueryClient({
		me: { user: { id: "u1" } } as unknown as Me,
		switches: allSwitches(true),
	});
	client.setQueryData<ExpeditionsResponse>(EXPEDITIONS_KEY, {
		eggFoundAt: null,
		now: NOW,
		recent: [],
		trips,
	});
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>{node}</QueryClientProvider>
	);
}

const rows = (trips: Expedition[]) =>
	html(
		<PetTripsList now={NOW} onBack={() => undefined} trips={trips} />,
		trips
	);

describe("the rows", () => {
	test("pets that are out: the map, who they are and the time left", () => {
		const page = rows([OUT]);
		expect(page).toContain("Your pets are on 2Fort");
		expect(page).toContain("Rex");
		expect(page).toContain("back in");
		expect(page).toContain("data-map-picture=");
		expect(page).not.toContain("Collect");
	});

	test("pets that are back: Collect, and not what they found", () => {
		const page = rows([BACK]);
		expect(page).toContain("Your pets are back from 2Fort");
		expect(page).toContain("Collect");
		expect(page).not.toContain("4.80");
	});
});

describe("the notification", () => {
	const notice = (id: string) => ({
		href: expeditionBackHref(id),
		type: EXPEDITION_BACK_NOTICE,
	});
	const answer = (
		about: { href: string | null; type: string },
		trips: Expedition[]
	) =>
		html(<TripBackAnswer notice={about} onAnswered={() => undefined} />, trips);

	test("has Collect until the trip is collected", () => {
		expect(answer(notice(BACK.id), [OUT, BACK])).toContain("Collect");
		expect(answer(notice(BACK.id), [OUT])).toBe("");
		expect(answer(notice(OUT.id), [OUT, BACK])).toBe("");
	});

	test("any other one, and one from before this, has none", () => {
		expect(
			answer({ href: expeditionBackHref(BACK.id), type: "items.gift" }, [BACK])
		).toBe("");
		expect(
			expeditionBackTrip({
				href: "/pets/expeditions",
				type: EXPEDITION_BACK_NOTICE,
			})
		).toBeNull();
	});
});
