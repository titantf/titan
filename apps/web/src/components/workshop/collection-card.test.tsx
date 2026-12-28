/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CollectionMosaic } from "./collection-card";

const urls = ["a", "b", "c", "d", "e"].map((n) => `https://titan.tf/${n}.png`);

/** How many pictures a collection of `thumbnails` shows, and how many are tall. */
const mosaic = (thumbnails: string[]) => {
	const html = renderToStaticMarkup(
		<CollectionMosaic card={{ cover: thumbnails[0] ?? "", thumbnails }} />
	);
	return [html.split("<img").length - 1, html.split("row-span-2").length - 1];
};

describe("CollectionMosaic", () => {
	test("two and three pictures fill the square", () => {
		expect(mosaic(urls.slice(0, 2))).toEqual([2, 2]);
		expect(mosaic(urls.slice(0, 3))).toEqual([3, 1]);
	});

	test("four are a cell each, and more stay out", () => {
		expect(mosaic(urls.slice(0, 4))).toEqual([4, 0]);
		expect(mosaic(urls)).toEqual([4, 0]);
	});

	test("one fills it alone, also beside an item without a picture", () => {
		expect(mosaic(urls.slice(0, 1))).toEqual([1, 0]);
		expect(mosaic([urls[0] ?? "", ""])).toEqual([1, 0]);
	});
});
