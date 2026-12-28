/// <reference types="bun" />
// An offered item that was sold or traded meanwhile has no tile. The panel
// must still say that it is in the offer and give a way to take it out:
// without that, every "Send" is refused until the page is loaded again.
import { describe, expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { OfferSidePanel } from "./offer-side-panel";

const noop = () => undefined;

const panel = (items: string[], unlisted: string[]) =>
	renderWithSwitches(
		<OfferSidePanel
			entries={[]}
			onClearCredits={noop}
			onClearGems={noop}
			onRemove={noop}
			side={{ credits: "", gems: "", items }}
			title="You"
			unlisted={unlisted}
			user={null}
		/>,
		null
	);

describe("OfferSidePanel", () => {
	test("an item without a tile is named, with a Remove button", () => {
		const html = panel(["gone"], ["gone"]);
		expect(html).toContain("Not in the item list: 1.");
		expect(html).toContain(">Remove</button>");
		expect(html).not.toContain("Nothing added yet.");
	});

	test("an empty side only says that nothing is added", () => {
		const html = panel([], []);
		expect(html).toContain("Nothing added yet.");
		expect(html).not.toContain("Not in the item list");
	});
});
