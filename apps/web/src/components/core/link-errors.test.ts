import { describe, expect, test } from "bun:test";
import { linkErrorMessage, withoutLinkError } from "./link-errors";

describe("linkErrorMessage (#786)", () => {
	test("explains an expired or used link", () => {
		const text = linkErrorMessage("state_mismatch");
		expect(text).toContain("already used");
		expect(text).toContain("within 10 minutes");
	});

	test("does not blame expiry when the provider fails", () => {
		const text = linkErrorMessage("invalid_code");
		expect(text).not.toContain("expired");
		expect(text).toContain("Wait a minute");
	});

	test("names a link finished while signed in as someone else", () => {
		expect(linkErrorMessage("link_other_account")).toContain(
			"another titan.tf account"
		);
	});

	test("says how to free an account another player linked", () => {
		const text = linkErrorMessage("account_already_linked_to_different_user");
		expect(text).toContain("already linked to another titan.tf player");
		expect(text).toContain("Disconnect it there first");
		expect(text).toContain("/unlink");
	});

	test("shows unknown codes so a screenshot names the reason", () => {
		expect(linkErrorMessage("internal_server_error")).toBe(
			"Linking didn't finish (internal_server_error). Please try again."
		);
	});

	test("never echoes markup or inherited keys", () => {
		expect(linkErrorMessage("<b>x</b>")).toBe(
			"Linking didn't finish (bxb). Please try again."
		);
		expect(linkErrorMessage("toString")).toContain("(toString)");
		expect(linkErrorMessage("")).toContain("(unknown)");
	});

	test("a second account of one provider: unlink the first one", () => {
		const text = linkErrorMessage("link_second_account");
		expect(text).toContain("Unlink the current one first");
		expect(text).toContain("then link the new one");
	});
});

describe("withoutLinkError (#1525)", () => {
	test("keeps the page and the rest of its address", () => {
		expect(
			withoutLinkError(
				"https://titan.tf/apply/moderator?preview=1&error=access_denied&error_description=No"
			)
		).toBe("/apply/moderator?preview=1");
	});

	test("an address with nothing else has no question mark left", () => {
		expect(withoutLinkError("https://titan.tf/plus?error=no_code")).toBe(
			"/plus"
		);
		expect(withoutLinkError("https://titan.tf/plus")).toBe("/plus");
	});

	test("never leaves the site", () => {
		for (const path of ["//evil.example/a", "/\\evil.example/a"]) {
			expect(withoutLinkError(`https://titan.tf${path}?error=no_code`)).toBe(
				"/evil.example/a"
			);
		}
	});
});
