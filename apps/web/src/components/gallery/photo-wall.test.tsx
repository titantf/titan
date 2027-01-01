/// <reference types="bun" />

// The walls /history and /weare (#2617): their pictures waited, invisible, for
// the page's script, which a slow phone runs seconds after they are in.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { MediaViewer } from "@/components/media-viewer/media-viewer";

import { PhotoWall } from "./photo-wall";
import type { GalleryImage } from "./types";

const picture = (id: string): GalleryImage => ({
	color: "#112233",
	date: "2021-06-01T00:00:00.000Z",
	height: 1080,
	id,
	name: "image.png",
	width: 1920,
});

test("the server's HTML shows every picture without the page's script", () => {
	const html = renderToStaticMarkup(
		<MediaViewer items={[]}>
			<PhotoWall
				base="https://media.titan.tf/gallery"
				eagerCount={1}
				images={[picture("a"), picture("b")]}
				label="Pictures"
				set="history"
				varied={false}
			/>
		</MediaViewer>
	);
	const pictures = html.match(/<img[^>]*>/g) ?? [];
	expect(pictures).toHaveLength(2);
	for (const one of pictures) {
		expect(one).not.toContain("opacity-0");
	}
	// The top of the page is asked for before the scripts (#1459).
	expect(pictures[0]).toContain('fetchPriority="high"');
	expect(pictures[1]).not.toContain("fetchPriority");
});
