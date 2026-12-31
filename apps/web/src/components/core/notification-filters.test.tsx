/// <reference types="bun" />
// The categories of the notifications page: 44px for a finger, and counts
// that can be read.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { TAP_TALL } from "@/lib/tap-area";

import { Chip, RailItem } from "./notification-filters";

const BUTTON = /<button[^>]*>/;
const nothing = () => undefined;

describe("the categories beside the list", () => {
	const html = renderToStaticMarkup(
		<RailItem active={false} count={0} onSelect={nothing} total={12} />
	);

	test("a row is 44px high on a touch screen", () => {
		expect(html.match(BUTTON)?.[0]).toContain("pointer-coarse:min-h-[44px]");
	});

	test("the count is in the full muted colour, not a paler one", () => {
		expect(html).toContain(">12</span>");
		expect(html).not.toContain("text-muted-foreground/");
	});
});

test("a category chip on a phone has a tall tap area", () => {
	const button = renderToStaticMarkup(
		<Chip active={false} count={0} onSelect={nothing} />
	).match(BUTTON)?.[0];
	for (const name of TAP_TALL.split(" ")) {
		expect(button).toContain(name);
	}
});
