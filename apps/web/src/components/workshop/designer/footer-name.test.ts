import { describe, expect, test } from "bun:test";
import { designerKind } from "@hype/contracts/workshop-designer";

import { footerName } from "./footer-name";

describe("footerName", () => {
	const kind = designerKind("name-tag");

	test("leaves the colour codes of a name out", () => {
		expect(footerName({ kind, name: "Prin#c24b50X#ffffffe" })).toBe("PrinXe");
	});

	test("a name that is only codes, or empty, gives the kind", () => {
		expect(footerName({ kind, name: "#c24b50" })).toBe("Name Tag");
		expect(footerName({ kind, name: " " })).toBe("Name Tag");
	});
});
