/// <reference types="bun" />

// The shared image viewer's server markup: each picture is a button that
// opens the viewer, and nothing of the viewer itself renders until it opens.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { DownloadArt } from "../downloads/download-art";
import { SpoilerHtml } from "../site/spoiler-html";
import { SubmissionImages } from "../workshop/submission-images";
import {
	MediaViewer,
	ViewerTrigger,
	viewerCaption,
	viewerCount,
} from "./media-viewer";

const TRIGGER = /<button[^>]*aria-haspopup="dialog"/g;

describe("viewer text", () => {
	test("counts as 3 of 12", () => {
		expect(viewerCount(3, 12)).toBe("3 of 12");
		expect(viewerCount(1, 1200)).toBe("1 of 1,200");
	});

	test("joins a caption and its date, and shows nothing without text", () => {
		const base = { id: "a", src: "/a.jpg", alt: "" };
		expect(viewerCaption({ ...base, caption: "Badwater", meta: "May 2" })).toBe(
			"Badwater · May 2"
		);
		expect(viewerCaption({ ...base, meta: "May 2" })).toBe("May 2");
		expect(viewerCaption(base)).toBeUndefined();
	});
});

describe("MediaViewer", () => {
	test("renders a zoom button per picture and no dialog while closed", () => {
		const items = [
			{ id: "one", src: "/one.jpg", alt: "Upward at dusk" },
			{ id: "two", src: "/two.jpg", alt: "Gold Rush, stage 3" },
		];
		const html = renderToStaticMarkup(
			<MediaViewer items={items}>
				{items.map((item) => (
					<ViewerTrigger
						aria-label={`Open ${item.alt}`}
						itemId={item.id}
						key={item.id}
					>
						{(imageRef) => (
							// biome-ignore lint/performance/noImgElement: a plain picture, as on the site
							<img
								alt={item.alt}
								height={90}
								ref={imageRef}
								src={item.src}
								width={160}
							/>
						)}
					</ViewerTrigger>
				))}
			</MediaViewer>
		);
		expect(html.match(TRIGGER)?.length).toBe(2);
		expect(html).toContain('type="button"');
		expect(html).toContain("cursor-zoom-in");
		expect(html).toContain('aria-label="Open Upward at dusk"');
		expect(html).not.toContain("Image viewer");
		expect(html).not.toContain('role="dialog"');
	});
});

describe("pictures wired to the viewer", () => {
	test("workshop screenshots each open the viewer", () => {
		const html = renderToStaticMarkup(
			<SubmissionImages
				images={[
					{ id: "s1", url: "/s1.png", title: "Spawn", description: "" },
					{ id: "s2", url: "/s2.png", title: "", description: "" },
				]}
			/>
		);
		expect(html.match(TRIGGER)?.length).toBe(2);
		expect(html).toContain('aria-label="Open Spawn"');
		expect(html).toContain('aria-label="Open screenshot"');
	});

	test("a download's collage opens the viewer, at most five tiles", () => {
		const art = Array.from({ length: 7 }, (_, i) => ({
			alt: `Shot ${i + 1}`,
			height: 900,
			src: `/shot-${i + 1}.webp`,
			width: 1600,
		}));
		const html = renderToStaticMarkup(
			<DownloadArt art={art} name="Hype HUD" />
		);
		expect(html.match(TRIGGER)?.length).toBe(5);
		expect(html).toContain('aria-label="Open Shot 1"');
		expect(html).not.toContain('aria-label="Open Shot 6"');
		expect(html).toContain("+2");
	});

	test("post HTML keeps its markup and gains the zoom styles", () => {
		const html = renderToStaticMarkup(
			<SpoilerHtml
				className="prose"
				html='<p><img alt="Map" src="/m.png"></p>'
			/>
		);
		expect(html).toContain('<img alt="Map" src="/m.png">');
		expect(html).toContain("prose");
		expect(html).toContain("cursor-zoom-in");
		expect(html).not.toMatch(TRIGGER);
	});
});
