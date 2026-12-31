// What stays typed on the server settings after a save (titantf/titan#5302).
import { describe, expect, test } from "bun:test";

import { withoutSaved } from "./config-patch";

describe("withoutSaved", () => {
	const sent = { seedRoleId: "1", siteUrl: "https://titan.tf" };

	test("the saved fields go back to what the server stores", () => {
		expect(withoutSaved({ ...sent }, sent)).toEqual({});
	});

	test("text typed during the save stays, in another field or the same", () => {
		expect(
			withoutSaved(
				{ ...sent, fastDlBaseUrl: "https://dl", seedRoleId: "12" },
				sent
			)
		).toEqual({ fastDlBaseUrl: "https://dl", seedRoleId: "12" });
	});

	test("a field emptied during the save stays empty", () => {
		expect(withoutSaved({ ...sent, siteUrl: "" }, sent)).toEqual({
			siteUrl: "",
		});
	});
});
