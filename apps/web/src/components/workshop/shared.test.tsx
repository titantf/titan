/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ON_MEDIA_BADGE, StatusBadge } from "./shared";

describe("StatusBadge", () => {
	test("over a thumbnail it gets a solid, readable surface", () => {
		const html = renderToStaticMarkup(
			<StatusBadge onMedia result="accepted" />
		);
		for (const cls of ON_MEDIA_BADGE.split(" ")) {
			expect(html).toContain(cls);
		}
	});

	test("inline it keeps the plain outline look", () => {
		const html = renderToStaticMarkup(<StatusBadge result="accepted" />);
		expect(html).not.toContain("bg-background/90");
		expect(html).toContain("Accepted");
	});
});
