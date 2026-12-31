import { afterEach, describe, expect, test } from "bun:test";

import { rendererName } from "@/lib/renderer-name";

const NAMES = ["document", "OffscreenCanvas", "Worker"] as const;
const before = NAMES.map((name) =>
	Object.getOwnPropertyDescriptor(globalThis, name)
);

const put = (name: (typeof NAMES)[number], value: unknown) =>
	Object.defineProperty(globalThis, name, {
		configurable: true,
		value,
		writable: true,
	});

/** A canvas whose 3D is drawn by `renderer`; null has no 3D. */
const canvasOf = (renderer: string | null) => ({
	getContext: () =>
		renderer === null
			? null
			: { getExtension: () => null, getParameter: () => renderer },
});

const calm = () => Promise.resolve();

interface Page {
	/** How often the page itself was asked, which makes it stand still. */
	asked: number;
	/** Workers started and not ended again. */
	working: number;
}

/**
 * A page whose graphics card is a GeForce, with workers that run the real
 * script on a canvas of their own: `inWorker` draws there, "blocked" is a page
 * that allows no such worker.
 */
function pageWith(inWorker: string | null): Page {
	const page: Page = { asked: 0, working: 0 };
	put("document", {
		createElement: () => {
			page.asked += 1;
			return canvasOf("GeForce");
		},
	});
	put(
		"OffscreenCanvas",
		class {
			getContext = canvasOf(inWorker).getContext;
		}
	);
	put(
		"Worker",
		class {
			onerror?: () => void;
			onmessage?: (event: { data: string | null }) => void;
			constructor(address: string) {
				page.working += 1;
				this.run(address).catch(() => this.onerror?.());
			}
			async run(address: string) {
				const script = await (await fetch(address)).text();
				if (inWorker === "blocked") {
					throw new Error("not allowed");
				}
				new Function("postMessage", script)((data: string | null) =>
					this.onmessage?.({ data })
				);
			}
			terminate() {
				page.working -= 1;
			}
		}
	);
	return page;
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

describe("the name of what draws 3D", () => {
	test("comes from a worker, so the page does not stand still", async () => {
		const page = pageWith("SwiftShader");
		expect(await rendererName(calm)).toBe("SwiftShader");
		expect(page).toEqual({ asked: 0, working: 0 });
	});

	test("comes from the page when workers have no 3D", async () => {
		const page = pageWith(null);
		expect(await rendererName(calm)).toBe("GeForce");
		expect(page).toEqual({ asked: 1, working: 0 });
	});

	test("does not come from the page before its calm moment", async () => {
		const page = pageWith(null);
		let start: () => void = () => undefined;
		const name = rendererName(
			() =>
				new Promise((resolve) => {
					start = resolve;
				})
		);
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(page.asked).toBe(0);
		start();
		expect(await name).toBe("GeForce");
	});

	test("comes from the page when the worker is not allowed", async () => {
		const page = pageWith("blocked");
		expect(await rendererName(calm)).toBe("GeForce");
		expect(page).toEqual({ asked: 1, working: 0 });
	});

	test("comes from the page in a browser without such canvases", async () => {
		const page = pageWith("SwiftShader");
		put("OffscreenCanvas", undefined);
		expect(await rendererName(calm)).toBe("GeForce");
		expect(page).toEqual({ asked: 1, working: 0 });
	});
});
