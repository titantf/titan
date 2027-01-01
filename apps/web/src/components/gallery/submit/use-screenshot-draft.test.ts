import { describe, expect, test } from "bun:test";

import {
	type PickedPicture,
	type ScreenshotDraft,
	withStill,
} from "./use-screenshot-draft";

const still = (name: string) => new File([name], name, { type: "image/jpeg" });

const draft = (picture: Partial<PickedPicture>): ScreenshotDraft => ({
	caption: "",
	key: "first",
	map: null,
	picture: { file: still("a.mp4"), size: null, url: "blob:a", ...picture },
	problem: null,
	showName: true,
	year: null,
	yearFromFile: false,
});

describe("the picture of a video (#6431)", () => {
	test("taken again at the same moment changes nothing", () => {
		const now = draft({ still: still("one"), stillAt: 3 });
		expect(withStill(now, still("two"), 3.0001)).toBe(now);
	});

	test("another moment is another picture and another request", () => {
		const two = still("two");
		const next = withStill(draft({ still: still("one"), stillAt: 3 }), two, 8);
		expect(next.picture).toMatchObject({ still: two, stillAt: 8 });
		expect(next.key).not.toBe("first");
	});

	test("the first one is taken; a picture has none", () => {
		const one = still("one");
		expect(withStill(draft({ still: null }), one, 0).picture?.still).toBe(one);
		const photo = draft({});
		expect(withStill(photo, one, 0)).toBe(photo);
	});
});
