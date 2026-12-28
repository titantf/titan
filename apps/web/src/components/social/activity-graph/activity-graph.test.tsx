/// <reference types="bun" />

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ActivityGraph } from "./activity-graph";

// Sent before the first paint of every profile: one element per day was a
// quarter of that page's elements (#1459).
test("a year is a few shapes, and still one named picture", () => {
	const html = renderToStaticMarkup(
		<ActivityGraph
			activity={{
				days: [{ date: "2026-11-30", seconds: 7200, sessions: 2 }],
				from: "2025-11-26",
				to: "2026-12-01",
			}}
		/>
	);
	expect(html).toContain('role="img"');
	expect(html).toContain("Hours played per day.");
	expect(html).toContain("2 h played in the last year");
	// The empty days and the one shade that was played; no day is picked.
	expect(html.match(/<path/g)).toHaveLength(2);
	expect(html).not.toContain("<rect");
});
