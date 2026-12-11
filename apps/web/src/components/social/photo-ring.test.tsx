/// <reference types="bun" />

// The feed's photo ring: one dot per card with the front one marked, and
// "+N" for the photos past the ring.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { PhotoRing } from "./photo-ring";
import type { PostAttachment } from "./types";

const photo = (i: number): PostAttachment => ({
	height: 900,
	id: `p${i}`,
	url: `/p${i}.jpg`,
	width: 1600,
});

const DOT = /aria-label="Photo \d+ of \d+"/gu;

describe("PhotoRing dots", () => {
	test("one dot per card, the first in front", () => {
		const html = renderToStaticMarkup(
			<PhotoRing onOpen={() => undefined} photos={[0, 1, 2].map(photo)} />
		);
		expect(html.match(DOT)).toHaveLength(3);
		expect(html.match(/aria-current="true"/gu)).toHaveLength(1);
		expect(html).toContain('aria-current="true" aria-label="Photo 1 of 3"');
		expect(html).not.toContain("Open all");
	});

	test("counts the photos past the ring and offers +N", () => {
		const html = renderToStaticMarkup(
			<PhotoRing
				more={4}
				onOpen={() => undefined}
				photos={[0, 1, 2, 3, 4, 5, 6, 7].map(photo)}
			/>
		);
		expect(html.match(DOT)).toHaveLength(8);
		expect(html).toContain('aria-label="Photo 8 of 12"');
		expect(html).toContain('aria-label="Open all 12 photos"');
		expect(html).toContain(">+4</button>");
	});
});
