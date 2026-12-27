/// <reference types="bun" />

// The picture of a map in the server's HTML (#3099).
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MapPicture } from "@/components/servers/map-picture";
import { mapSources } from "@/lib/art-src";

const COVER = "https://media.titan.tf/maps/mvm_coaltown/a/view.webp";

/** What the server sends: the covers are not read there. */
const html = (props: Partial<ComponentProps<typeof MapPicture>>) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<MapPicture map="mvm_coaltown" {...props} />
		</QueryClientProvider>
	);

describe("the picture of a map in the HTML", () => {
	test("the first one of a page is there and loads before the rest", () => {
		const first = html({ cover: COVER, first: true });
		expect(first).toContain(`src="${mapSources(COVER, 400).src}"`);
		expect(first).toContain('loading="eager"');
		expect(first.toLowerCase()).toContain('fetchpriority="high"');
	});

	test("one in a list waits until it is near the screen", () => {
		const listed = html({ cover: COVER });
		expect(listed).toContain(`src="${mapSources(COVER, 400).src}"`);
		expect(listed).toContain('loading="lazy"');
		expect(listed.toLowerCase()).not.toContain("fetchpriority");
	});

	test("without its cover a plate holds its place", () => {
		const plate = html({ first: true });
		expect(plate).toContain('data-map-picture="loading"');
		expect(plate).not.toContain("<img");
	});
});
