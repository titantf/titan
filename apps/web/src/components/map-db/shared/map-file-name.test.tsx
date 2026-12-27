/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { MapFileName } from "./map-file-name";

const html = (name: string) =>
	renderToStaticMarkup(<MapFileName name={name} />);

describe("a map's file name on a card", () => {
	test("can break after each underscore and is not cut", () => {
		expect(html("slender_fiveroundsatfreddys_b5")).toBe(
			'<span class="break-words">slender_<wbr/>fiveroundsatfreddys_<wbr/>b5</span>'
		);
	});

	test("a name without an underscore stays as it is", () => {
		expect(html("upward")).toBe('<span class="break-words">upward</span>');
	});
});
