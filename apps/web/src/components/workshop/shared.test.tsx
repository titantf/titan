/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
	ON_MEDIA_BADGE,
	StatusBadge,
	VoteStatusBadge,
	voteStatusLabel,
} from "./shared";

describe("StatusBadge", () => {
	test("over a thumbnail it gets a solid, readable surface", () => {
		const html = renderToStaticMarkup(
			<StatusBadge onMedia result="accepted" />
		);
		for (const cls of ON_MEDIA_BADGE.split(" ")) {
			expect(html).toContain(cls);
		}
	});

	test("inline it is a tint of its colour, without a line around it", () => {
		const html = renderToStaticMarkup(<StatusBadge result="accepted" />);
		expect(html).not.toContain("bg-background/90");
		expect(html).toContain("bg-success/10");
		expect(html).not.toContain("border-success");
		expect(html).toContain("Accepted");
	});

	test("a mission its maker must change says so", () => {
		expect(renderToStaticMarkup(<StatusBadge result="changes" />)).toContain(
			"Needs changes"
		);
	});
});

describe("vote status", () => {
	test("open votes read In progress, ended ones Ended", () => {
		expect(voteStatusLabel("pending", false)).toBe("In progress");
		expect(voteStatusLabel("pending", true)).toBe("Ended");
	});

	test("a reviewed vote keeps its result", () => {
		expect(voteStatusLabel("accepted", true)).toBe("Accepted");
		expect(voteStatusLabel("closed_mod", false)).toBe("Closed by mod");
	});

	test("the badge shows the same label", () => {
		const html = renderToStaticMarkup(
			<VoteStatusBadge expired={false} result="pending" />
		);
		expect(html).toContain("In progress");
		expect(html).not.toContain("Pending");
	});
});
