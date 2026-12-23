import { describe, expect, test } from "bun:test";

import {
	type MapRender,
	renderKey,
	renderSchema,
	viewsToSave,
} from "./renders";

const KEY = /^maps\/cp_badlands\/a73b735d\/spectator-[0-9a-f]{12}\.webp$/u;

const still = (file: string, score: number) => ({
	file,
	height: 1440,
	score,
	tint: "#6b5a4c",
	width: 2560,
});
const render: MapRender = {
	crc: "a73b735d",
	map: "cp_badlands",
	stills: [still("1.webp", 2.66), still("2.webp", 1.4)],
};
const held = (kind: string, status = "approved", url = "https://m/a.webp") => ({
	kind,
	status,
	url,
});

describe("viewsToSave", () => {
	test("a map without a picture from inside takes every view", () => {
		expect(viewsToSave(render, [])).toHaveLength(2);
		expect(viewsToSave(render, [held("overview")])).toHaveLength(2);
		expect(viewsToSave(render, [held("scraped", "hidden")])).toHaveLength(2);
		expect(
			viewsToSave(render, [held("upload", "approved", "https://m/menu.webp")])
		).toHaveLength(2);
	});

	test("next to a picture from inside only good views are saved", () => {
		for (const kind of ["scraped", "upload"]) {
			expect(viewsToSave(render, [held(kind)]).map((s) => s.file)).toEqual([
				"1.webp",
			]);
		}
	});
});

test("the key names the map, its version and the picture", () => {
	const one = renderKey(render, new Uint8Array([1]));
	expect(one).toMatch(KEY);
	expect(renderKey(render, new Uint8Array([1]))).toBe(one);
	expect(renderKey(render, new Uint8Array([2]))).not.toBe(one);
});

test("a report with a path in its names is refused", () => {
	expect(renderSchema.safeParse(render).success).toBe(true);
	expect(renderSchema.safeParse({ ...render, map: "../x" }).success).toBe(
		false
	);
	expect(
		renderSchema.safeParse({ ...render, stills: [still("../1.webp", 3)] })
			.success
	).toBe(false);
});
