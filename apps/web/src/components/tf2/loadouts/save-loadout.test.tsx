/// <reference types="bun" />

// The builder's Save on a phone: the visibility select and Save take a row of
// their own, so they cannot shrink under Copy link beside them.

import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { LoadoutLink } from "../loadout-link";
import { SaveLoadout } from "./save-loadout";

const SAVE_ROW = /<div class="([^"]*)" data-save-row="">/;

const LOADOUT: LoadoutLink = {
	cls: "soldier",
	effect: "",
	held: "primary",
	kit: null,
	name: "Rocket Jumper",
};

function render(signedIn: boolean): string {
	const client = new QueryClient();
	if (signedIn) {
		client.setQueryData(ME_QUERY_KEY, { id: "viewer" });
	}
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<SaveLoadout
				catalog={null}
				loadout={LOADOUT}
				onNameMissing={() => undefined}
				opened={{ adopt: () => undefined, detail: null, mine: false }}
			/>
		</QueryClientProvider>
	);
}

describe("save loadout", () => {
	test("signed in, Save and its select take a phone row of their own", () => {
		const html = render(true);
		const classes = (SAVE_ROW.exec(html)?.[1] ?? "").split(" ");
		expect(classes).toEqual(
			expect.arrayContaining(["basis-full", "sm:basis-auto", "sm:flex-none"])
		);
		// min-w-0 let the row shrink to nothing and Save slide under Copy link.
		expect(classes).not.toContain("min-w-0");
		expect(html).toContain("Who can see this loadout");
		expect(html).toContain("Save");
	});

	test("signed out, it leads to sign-in", () => {
		const html = render(false);
		expect(html).toContain("Sign in to save");
		expect(html).not.toContain("data-save-row");
	});
});
