/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";

import { setGoWithout } from "@/lib/optional-part";
import { AskedPart } from "./asked-part";

afterEach(() => setGoWithout(() => false));

/** The boundary after a child threw `error`, and how often it told the page. */
function caught(error: Error) {
	let missing = 0;
	const part = new AskedPart({
		children: "menu",
		onMissing: () => {
			missing += 1;
		},
	});
	part.setState = (next: unknown) => {
		part.state = { ...part.state, ...(next as Partial<typeof part.state>) };
	};
	expect(part.render()).toBe("menu");
	part.setState(AskedPart.getDerivedStateFromError());
	part.componentDidCatch(error);
	return { missing: () => missing, part };
}

describe("AskedPart", () => {
	test("a missing file leaves the page and tells it", () => {
		setGoWithout(() => true);
		const { missing, part } = caught(new Error("Failed to load chunk /a.js"));
		expect(missing()).toBe(1);
		expect(part.render()).toBeNull();
	});

	test("a bug in the part goes on to the error screen", () => {
		const bug = new Error("x is undefined");
		const { missing, part } = caught(bug);
		expect(missing()).toBe(0);
		expect(() => part.render()).toThrow(bug);
	});
});
