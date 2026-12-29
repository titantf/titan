/// <reference types="bun" />
import { expect, test } from "bun:test";

import { commentHref, isPostPage, postHref } from "./post-href";

test("the pages of a post and of its comments are post pages", () => {
	expect(isPostPage(postHref("65f0c0ffee65f0c0ffee65f0"))).toBe(true);
	expect(isPostPage(commentHref("65f0c0ffee65f0c0ffee65f0"))).toBe(true);
});

test("a feed, a profile or no path is not", () => {
	for (const path of ["/", "/feed/recent", "/activity", "/u/1", null]) {
		expect(isPostPage(path)).toBe(false);
	}
});
