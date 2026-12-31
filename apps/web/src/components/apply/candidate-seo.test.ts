/// <reference types="bun" />
// Every candidate's page had the title "Staff candidate" (#6252).
import { describe, expect, mock, test } from "bun:test";

mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { candidateSeo } = await import("./candidate-seo");

const PERSON = {
	avatar: "",
	id: "p1",
	level: 12,
	name: "Example Player",
	nameColor: "FFFFFF",
	steamId: null,
};

describe("candidateSeo", () => {
	const seo = candidateSeo({
		id: "c1",
		person: PERSON,
		pitch: "I am on every **evening** and like to help new players.",
		position: "moderator",
	});

	test("the tab and a shared link say who applies for which role", () => {
		expect(seo.title).toBe("Example Player for Moderator · Staff candidates");
		expect(seo.openGraph?.title).toBe(
			"Example Player for Moderator · Staff candidates · titan.tf"
		);
	});

	test("the description starts with the pitch, as plain text", () => {
		expect(seo.description).toBe(
			"Example Player applies for Moderator on Titan. I am on every evening and like to help new players."
		);
	});

	test("the link is the candidate's own and stays out of search", () => {
		expect(seo.alternates?.canonical).toBe(
			"https://titan.tf/apply/candidates/c1"
		);
		expect(seo.robots).toEqual({ follow: false, index: false });
	});
});
