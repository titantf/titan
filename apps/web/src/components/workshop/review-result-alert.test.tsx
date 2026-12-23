/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ReviewResultAlert } from "./review-result-alert";
import type { ReviewResult } from "./types";

const html = (result: ReviewResult, remarks = "") =>
	renderToStaticMarkup(
		<ReviewResultAlert
			accepted={{ description: "It is in.", title: "Accepted" }}
			closed={{ lead: "Closed by", moderator: "staff", title: "Closed" }}
			remarks={remarks}
			result={result}
		/>
	);

describe("ReviewResultAlert", () => {
	test("a submission that needs changes says what staff wrote", () => {
		const page = html("changes", "Wave 3 has no way to win.");
		expect(page).toContain("Needs changes");
		expect(page).toContain("Wave 3 has no way to win.");
	});

	test("a closed one names who closed it and why", () => {
		expect(html("closed_mod", "Copied")).toContain(
			"Closed by staff (Reason: Copied)."
		);
		expect(html("closed")).toContain("Closed by the author.");
	});

	test("nothing shows while it is pending", () => {
		expect(html("pending")).toBe("");
	});
});
