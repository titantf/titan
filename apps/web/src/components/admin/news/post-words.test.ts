/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	postEditHref,
	postName,
	postNoun,
	postStatePath,
	postsKey,
	publishEffect,
	UNPUBLISH_EFFECT,
} from "./post-words";

describe("blog and patch note wording", () => {
	test("names: the title, or the patch number", () => {
		expect(postName({ title: "Winter update" })).toBe("Winter update");
		expect(postName({ title: "" })).toBe("Untitled");
		expect(postName({ number: "2.5", title: "Balance pass" })).toBe(
			"Patch 2.5"
		);
		expect(postNoun("blog")).toBe("blog post");
		expect(postNoun("patches")).toBe("patch note");
	});

	test("links go to the existing editors and the staff state routes", () => {
		const id = "a".repeat(24);
		expect(postEditHref("blog", { id })).toBe(`/blog/${id}/edit`);
		expect(postEditHref("patches", { id, number: "2.5" })).toBe(
			"/patches/2.5/edit"
		);
		expect(postStatePath("blog", { id })).toBe(
			`/api/social/staff/blog/${id}/state`
		);
		expect(postStatePath("patches", { id, number: "2.5" })).toBe(
			"/api/social/staff/patches/2.5/state"
		);
		expect(postsKey("blog")).not.toEqual(postsKey("patches"));
	});

	test("the publish confirm says what players will see", () => {
		expect(publishEffect({ announced: false, publishedBefore: false })).toBe(
			"Publishing posts it to the activity feed and announces it. Players can read it right away."
		);
		const again = publishEffect({ announced: true, publishedBefore: true });
		expect(again).toContain("nothing new is posted there");
		expect(again).toContain("not announced again");
		expect(
			publishEffect({ announced: false, publishedBefore: true })
		).not.toContain("announced");
	});

	test("unpublish says there is no delete", () => {
		expect(UNPUBLISH_EFFECT).toContain("There is no delete");
	});
});
