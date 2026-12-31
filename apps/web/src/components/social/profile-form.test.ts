/// <reference types="bun" />

// "Save profile" sends only what was typed, so a form that was open in another
// tab does not put old texts back.
import { describe, expect, test } from "bun:test";

import { draftBeside } from "./profile-form";

const SAVED = {
	bio: "Written in the other tab",
	contactEmail: "",
	language: "",
	statusText: "Old status",
	timezone: "",
	timezoneAuto: true,
	username: "scout",
};

describe("the profile form", () => {
	test("sends the typed field and not the others", () => {
		expect(draftBeside({ statusText: "New status" }, SAVED)).toEqual({
			statusText: "New status",
		});
	});

	test("a cleared field is a change, the saved text again is not", () => {
		expect(draftBeside({ statusText: "", username: "scout" }, SAVED)).toEqual({
			statusText: "",
		});
		expect(draftBeside(null, SAVED)).toEqual({});
	});

	test("an email typed in Settings is not sent where it does not show", () => {
		const typed = { contactEmail: "half@", statusText: "Hi" };
		const sent = draftBeside(typed, SAVED, "contactEmail");
		expect(sent).toEqual({ statusText: "Hi" });
		// It is still there for Settings after the save, and after a reset.
		expect(draftBeside(typed, sent)).toEqual({ contactEmail: "half@" });
	});

	test("after a save only what was typed meanwhile stays", () => {
		const sent = { bio: "One", statusText: "Hi" };
		expect(draftBeside({ bio: "One two", statusText: "Hi" }, sent)).toEqual({
			bio: "One two",
		});
	});
});
