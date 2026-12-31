import { afterEach, describe, expect, test } from "bun:test";

import { watchSpeed } from "@/lib/watch-speed";

const NAMES = [
	"document",
	"navigator",
	"OffscreenCanvas",
	"window",
	"Worker",
] as const;
const before = NAMES.map((name) =>
	Object.getOwnPropertyDescriptor(globalThis, name)
);

const put = (name: (typeof NAMES)[number], value: unknown) =>
	Object.defineProperty(globalThis, name, {
		configurable: true,
		value,
		writable: true,
	});

const GEFORCE = "ANGLE (NVIDIA GeForce RTX 3060)";
const SOFTWARE = "ANGLE (Google, SwiftShader driver)";

/**
 * A page on a device with `cores` that draws 3D with `renderer`; `calm` is its
 * quiet moment. Its workers have no 3D, unless `inWorker` puts one there.
 */
function pageOn(cores: number, renderer = GEFORCE) {
	const quiet: (() => void)[] = [];
	const timers = new Set<number>();
	const document = {
		createElement: () => ({
			getContext: () => ({
				getExtension: () => null,
				getParameter: () => renderer,
			}),
		}),
		readyState: "complete",
	};
	put("document", document);
	put("OffscreenCanvas", undefined);
	put("navigator", { deviceMemory: 8, hardwareConcurrency: cores });
	put("window", {
		addEventListener: () => undefined,
		cancelIdleCallback: () => {
			quiet.length = 0;
		},
		clearTimeout: (id: number) => {
			timers.delete(id);
		},
		document,
		removeEventListener: () => undefined,
		requestIdleCallback: (start: () => void) => quiet.push(start),
		setTimeout: () => {
			timers.add(1);
			return 1;
		},
	});
	const calm = async () => {
		await answered();
		for (const start of quiet.splice(0)) {
			start();
		}
		await answered();
	};
	return { calm, timers };
}

/** Long enough for a worker's answer and what follows from it. */
const answered = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Workers that say `renderer` draws 3D. */
function inWorker(renderer: string) {
	put("OffscreenCanvas", () => undefined);
	put(
		"Worker",
		class {
			onmessage?: (event: { data: string }) => void;
			constructor() {
				queueMicrotask(() => this.onmessage?.({ data: renderer }));
			}
			terminate() {
				this.onmessage = undefined;
			}
		}
	);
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

/** Counts how often the page was found slow. */
function watch() {
	const found = { slow: 0 };
	const stop = watchSpeed(() => {
		found.slow += 1;
	});
	return { found, stop };
}

describe("a weak device", () => {
	test("is found at once, and nothing looks on", () => {
		const page = pageOn(2);
		expect(watch().found.slow).toBe(1);
		expect(page.timers.size).toBe(0);
	});

	test("without a graphics card is found while the page loads", async () => {
		const page = pageOn(8);
		inWorker(SOFTWARE);
		const { found } = watch();
		await answered();
		expect(found.slow).toBe(1);
		expect(page.timers.size).toBe(0);
	});

	test("whose workers cannot say is asked once the page is calm", async () => {
		const page = pageOn(8, SOFTWARE);
		const { found } = watch();
		await answered();
		expect(found.slow).toBe(0);
		await page.calm();
		expect(found.slow).toBe(1);
		expect(page.timers.size).toBe(0);
	});

	test("is not looked for after the watching stopped", async () => {
		const page = pageOn(8, SOFTWARE);
		const { found, stop } = watch();
		stop();
		await page.calm();
		expect(found.slow).toBe(0);
	});

	test("a worker's answer after the watching stopped counts for nothing", async () => {
		pageOn(8);
		inWorker(SOFTWARE);
		const { found, stop } = watch();
		stop();
		await answered();
		expect(found.slow).toBe(0);
	});

	test("a good device is only watched for slow pages", async () => {
		const page = pageOn(8);
		const { found } = watch();
		await page.calm();
		expect(found.slow).toBe(0);
		expect(page.timers.size).toBe(1);
	});
});
