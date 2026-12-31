/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";

import { EARLY_LITE_SCRIPT } from "@/lib/early-lite";
import { rendererName } from "@/lib/renderer-name";
import { type Device, EARLY_LITE, isWeakDevice } from "@/lib/slow-device";

type Shared = typeof globalThis & {
	__titanRenderer?: Promise<string | null>;
};
const shared = globalThis as Shared;

afterEach(() => {
	shared.__titanRenderer = undefined;
});

interface Browser {
	connection?: { saveData?: boolean };
	deviceMemory?: number;
	hardwareConcurrency?: number;
	webdriver?: boolean;
}

/** Runs the script in a page's head; the answer is what <html> has then. */
async function lookAt(
	browser: Browser,
	renderer: string | null = "GeForce",
	had: string[] = []
) {
	const attributes = new Set(had);
	let working = 0;
	class FakeWorker {
		onmessage?: (event: { data: string | null }) => void;
		constructor() {
			working += 1;
			setTimeout(() => this.onmessage?.({ data: renderer }), 1);
		}
		terminate() {
			working -= 1;
		}
	}
	const root = {
		hasAttribute: (name: string) => attributes.has(name),
		setAttribute: (name: string) => attributes.add(name),
	};
	new Function(
		"navigator",
		"document",
		"Worker",
		"OffscreenCanvas",
		EARLY_LITE_SCRIPT
	)(browser, { documentElement: root }, FakeWorker, class {});
	const atOnce = attributes.has("data-lite");
	await shared.__titanRenderer;
	expect(working).toBe(0);
	return { atOnce, attributes: [...attributes].sort() };
}

const FOUND = ["data-lite", EARLY_LITE].sort();
const SIZES = [undefined, 1, 2, 4, 8];
const DEVICES: Device[] = SIZES.flatMap((cores) =>
	SIZES.flatMap((memory) => [
		{ cores, memory, renderer: "GeForce", saveData: false },
		{ cores, memory, renderer: "GeForce", saveData: true },
		{ cores, memory, renderer: "", saveData: false },
		{ cores, memory, renderer: "Google SwiftShader", saveData: false },
		{ cores, memory, renderer: "llvmpipe (LLVM 15)", saveData: false },
	])
);

describe("the device check in the page's head", () => {
	test.each(DEVICES)("finds what isWeakDevice finds: %j", async (device) => {
		const { cores, memory, renderer, saveData } = device;
		const { attributes } = await lookAt(
			{
				connection: { saveData },
				deviceMemory: memory,
				hardwareConcurrency: cores,
			},
			renderer
		);
		expect(attributes).toEqual(isWeakDevice(device) ? FOUND : []);
	});

	test("needs no worker for a device that says it is small", async () => {
		const { atOnce } = await lookAt({ hardwareConcurrency: 2 });
		expect(atOnce).toBe(true);
		expect(shared.__titanRenderer).toBeUndefined();
	});

	test("leaves a pick of Off alone, and a browser that a program drives", async () => {
		const off = ["data-lite-choice"];
		const small = { hardwareConcurrency: 2 };
		const picked = await lookAt(small, "GeForce", off);
		expect(picked.attributes).toEqual(off);
		const driven = await lookAt({ ...small, webdriver: true });
		expect(driven.attributes).toEqual([]);
	});

	test("gives its answer to the site, which does not ask again", async () => {
		await lookAt({ hardwareConcurrency: 8 }, "Radeon");
		const name = await rendererName(() => Promise.reject(new Error("asked")));
		expect(name).toBe("Radeon");
	});
});
