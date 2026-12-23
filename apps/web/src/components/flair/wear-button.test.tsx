/// <reference types="bun" />
// Profile items are worn where the player sees them (#1525): "Wear it" is a
// button that says when the item is on, and the inventory's Cosmetics show the
// player's look with its slots beside the items.
import { describe, expect, test } from "bun:test";
import type { FlairMine } from "@hype/contracts/flair";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { BackpackCosmeticsView } from "./backpack-cosmetics";
import { ProfileLookView } from "./profile-look";
import { FLAIR_QUERY_KEY } from "./use-my-flair";
import { WearButton } from "./wear-button";

const HAT = "hat-party";
const OWNER = "76561198000000001";
const OWNED = new Set([HAT]);
const SELF = { avatar: "", name: "Kettle Drum", steamId: OWNER };
const noop = () => undefined;

/** `node` for a player who owns the hat and wears `equipped`. */
const render = (node: ReactNode, equipped: FlairLoadout = {}) => {
	const client = new QueryClient();
	client.setQueryData(FLAIR_QUERY_KEY, {
		equipped,
		owned: [HAT],
	} as unknown as FlairMine);
	return renderWithSwitches(
		<QueryClientProvider client={client}>{node}</QueryClientProvider>,
		null
	);
};

const look = (panel: boolean) => (
	<ProfileLookView
		equipped={{ hat: HAT }}
		onEquip={noop}
		owned={OWNED}
		panel={panel}
		self={SELF}
	/>
);

describe("the Wear it button", () => {
	test("wears an item that is not on", () => {
		const html = render(<WearButton id={HAT} />);
		expect(html).toContain("Wear it");
		expect(html).not.toContain('aria-disabled="true"');
	});

	test("says that the item is on, and then does nothing", () => {
		const html = render(<WearButton id={HAT} />, { hat: HAT });
		expect(html).toContain("Wearing it");
		expect(html).toContain('aria-disabled="true"');
	});
});

describe("the look beside the inventory's Cosmetics", () => {
	test("has a slot to change for each kind the category holds", () => {
		const html = render(
			<BackpackCosmeticsView
				equipped={{ hat: HAT }}
				look={look(true)}
				onWear={noop}
				owned={OWNED}
				owner={OWNER}
			/>
		);
		expect(html).toContain("Preview of your profile card");
		expect(html).toContain('aria-label="Hat: Party hat"');
		expect(html).toContain('aria-label="Nameplate (empty)"');
		expect(html).toContain("1 worn");
		// Wardrobe kinds are not in this category.
		expect(html).not.toContain("Unusual effect");
	});

	test("the Loadout still shows every slot", () => {
		const html = render(look(false));
		expect(html).toContain('aria-label="Hat: Party hat"');
		expect(html).toContain('aria-label="Unusual effect (empty)"');
	});
});
