import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { isLeaving, stayingWith, untilStaying } from "../src/leaving";

const page = globalThis as unknown as Record<string, unknown>;
const before = {
	document: page.document,
	MutationObserver: page.MutationObserver,
};

/** An <html> with attributes, and an observer that hears of each change. */
function fakePage() {
	const marks = new Set<string>();
	const heard = new Set<() => void>();
	page.document = {
		documentElement: { hasAttribute: (name: string) => marks.has(name) },
	};
	page.MutationObserver = class {
		readonly #tell: () => void;
		constructor(listener: () => void) {
			this.#tell = listener;
		}
		disconnect() {
			heard.delete(this.#tell);
		}
		observe() {
			heard.add(this.#tell);
		}
	};
	const tell = () => {
		for (const hear of [...heard]) {
			hear();
		}
	};
	return {
		heard,
		mark: (name: string) => {
			marks.add(name);
			tell();
		},
		unmark: (name: string) => {
			marks.delete(name);
			tell();
		},
	};
}

/** Whether `promise` is done after everything already queued. */
async function isDone(promise: Promise<void>): Promise<boolean> {
	let done = false;
	promise.then(() => {
		done = true;
	});
	await new Promise((resolve) => {
		setTimeout(resolve, 0);
	});
	return done;
}

describe("the figures of a page the player leaves", () => {
	let html: ReturnType<typeof fakePage>;
	beforeEach(() => {
		html = fakePage();
	});
	afterEach(() => {
		Object.assign(page, before);
	});

	test("go on while no page is being left", async () => {
		expect(isLeaving()).toBe(false);
		expect(await isDone(untilStaying())).toBe(true);
		expect(html.heard.size).toBe(0);
	});

	test("wait until the next page is there", async () => {
		html.mark("data-leaving");
		expect(isLeaving()).toBe(true);
		const wait = untilStaying();
		expect(await isDone(wait)).toBe(false);
		html.mark("data-navigating");
		expect(await isDone(wait)).toBe(false);
		html.unmark("data-leaving");
		expect(await isDone(wait)).toBe(true);
		expect(html.heard.size).toBe(0);
	});

	test("are not built once their canvas went with the page", async () => {
		const canvas = { isConnected: true };
		const staying = stayingWith(canvas);
		await staying();
		html.mark("data-leaving");
		const wait = staying();
		canvas.isConnected = false;
		html.unmark("data-leaving");
		await expect(wait).rejects.toThrow("went with its page");
	});

	test("go on when they are still there, or never were on a page", async () => {
		html.mark("data-leaving");
		const kept = stayingWith({ isConnected: true })();
		const loose = stayingWith({ isConnected: false })();
		html.unmark("data-leaving");
		await Promise.all([kept, loose]);
		expect(html.heard.size).toBe(0);
	});
});

test("without a page there is nothing to wait for", async () => {
	expect(typeof document).toBe("undefined");
	expect(isLeaving()).toBe(false);
	expect(await isDone(untilStaying())).toBe(true);
});
