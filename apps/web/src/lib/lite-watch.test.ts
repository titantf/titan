/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";

import { applyLook, readLook } from "@/hooks/use-look";
import { DEFAULT_LOOK } from "@/lib/accent";
import { startLiteWatch } from "@/lib/lite-watch";
import { EARLY_LITE } from "@/lib/slow-device";

const NAMES = ["document", "navigator", "window"] as const;
const before = NAMES.map((name) =>
	Object.getOwnPropertyDescriptor(globalThis, name)
);
const DATA_NAME = /^data-|-([a-z])/g;

const put = (name: (typeof NAMES)[number], value: unknown) =>
	Object.defineProperty(globalThis, name, {
		configurable: true,
		value,
		writable: true,
	});

/** A page that still loads, in a browser with `cores` processor cores. */
function pageOn(cores: number, webdriver = false) {
	const attributes = new Map<string, string>();
	const document = {
		cookie: "",
		documentElement: {
			get dataset() {
				return Object.fromEntries(
					[...attributes].map(([name, value]) => [
						name.replace(DATA_NAME, (_all, letter?: string) =>
							letter ? letter.toUpperCase() : ""
						),
						value,
					])
				);
			},
			hasAttribute: (name: string) => attributes.has(name),
			removeAttribute: (name: string) => attributes.delete(name),
			setAttribute: (name: string, value: string) =>
				attributes.set(name, value),
			style: {
				[Symbol.iterator]: () => [].values(),
				removeProperty: () => "",
				setProperty: () => undefined,
			},
		},
		readyState: "loading",
	};
	put("document", document);
	put("navigator", { deviceMemory: 8, hardwareConcurrency: cores, webdriver });
	put("window", {
		addEventListener: () => undefined,
		clearTimeout: () => undefined,
		document,
		removeEventListener: () => undefined,
		setTimeout: () => 1,
	});
	applyLook(DEFAULT_LOOK);
	return attributes;
}

afterEach(() => {
	for (const [i, name] of NAMES.entries()) {
		const had = before[i];
		if (had) {
			Object.defineProperty(globalThis, name, had);
		} else {
			Reflect.deleteProperty(globalThis, name);
		}
	}
});

describe("low performance mode's Auto", () => {
	test("turns it on for a weak device while the page loads, and says so once", () => {
		const attributes = pageOn(2);
		let said = 0;
		startLiteWatch(() => {
			said += 1;
		});
		expect(attributes.has("data-lite")).toBe(true);
		expect(readLook()).toMatchObject({ lite: "auto", liteAuto: true });
		expect(said).toBe(1);
	});

	test("writes down what the page's head found, and says so once", () => {
		const attributes = pageOn(8);
		attributes.set("data-lite", "");
		attributes.set(EARLY_LITE, "");
		let said = 0;
		startLiteWatch(() => {
			said += 1;
		});
		expect(attributes.has(EARLY_LITE)).toBe(false);
		expect(readLook()).toMatchObject({ lite: "auto", liteAuto: true });
		expect(decodeURIComponent(document.cookie)).toContain("liteauto=1");
		expect(said).toBe(1);
	});

	test("leaves a pick of Off alone, and looks again when Auto is picked", () => {
		const attributes = pageOn(2);
		applyLook({ ...DEFAULT_LOOK, lite: "off" });
		startLiteWatch(() => undefined);
		expect(attributes.has("data-lite")).toBe(false);
		applyLook({ ...readLook(), lite: "auto" });
		expect(attributes.has("data-lite")).toBe(true);
	});

	test("leaves a browser alone that a program drives", () => {
		const attributes = pageOn(2, true);
		startLiteWatch(() => undefined);
		expect(attributes.has("data-lite")).toBe(false);
	});
});
