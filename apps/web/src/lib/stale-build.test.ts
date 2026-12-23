import { describe, expect, test } from "bun:test";

import {
	hasUnsavedText,
	isStaleBuildError,
	reloadForNewBuild,
	STALE_RELOAD_GAP_MS,
	STALE_RELOAD_KEY,
} from "./stale-build";

const chunkError = () => {
	const error = new Error(
		"Failed to load chunk /_next/static/chunks/abc123.js from module 64526"
	);
	error.name = "ChunkLoadError";
	return error;
};

const unsaved = () => false;

const memory = () => {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		map,
		setItem: (key: string, value: string) => {
			map.set(key, value);
		},
	};
};

describe("isStaleBuildError", () => {
	test("knows the old-build errors of Next.js and the browsers", () => {
		expect(isStaleBuildError(chunkError())).toBe(true);
		expect(isStaleBuildError(new Error("Loading chunk 123 failed."))).toBe(
			true
		);
		expect(isStaleBuildError(new Error("Loading CSS chunk app failed"))).toBe(
			true
		);
		expect(
			isStaleBuildError(
				new TypeError("Failed to fetch dynamically imported module: /x.js")
			)
		).toBe(true);
		expect(
			isStaleBuildError(new TypeError("Importing a module script failed."))
		).toBe(true);
		expect(
			isStaleBuildError(
				new Error(
					"Module 5120 was instantiated because it was required from module 77, but the module factory is not available."
				)
			)
		).toBe(true);
	});

	test("leaves every other error to the error screen", () => {
		expect(
			isStaleBuildError(new Error("Cannot read properties of undefined"))
		).toBe(false);
		expect(isStaleBuildError("ChunkLoadError")).toBe(false);
		expect(isStaleBuildError(null)).toBe(false);
	});
});

describe("reloadForNewBuild", () => {
	test("reloads once for an old build, then not again within a minute", () => {
		const storage = memory();
		let reloads = 0;
		const reload = () => {
			reloads += 1;
		};
		const now = 1_000_000;
		expect(
			reloadForNewBuild(chunkError(), { now, reload, storage, unsaved })
		).toBe(true);
		expect(storage.map.get(STALE_RELOAD_KEY)).toBe(String(now));
		expect(
			reloadForNewBuild(chunkError(), {
				now: now + 5000,
				reload,
				storage,
				unsaved,
			})
		).toBe(false);
		expect(reloads).toBe(1);
		expect(
			reloadForNewBuild(chunkError(), {
				now: now + STALE_RELOAD_GAP_MS,
				reload,
				storage,
				unsaved,
			})
		).toBe(true);
		expect(reloads).toBe(2);
	});

	test("never reloads over unsaved text, and still may once it is gone", () => {
		const storage = memory();
		let reloads = 0;
		const reload = () => {
			reloads += 1;
		};
		expect(
			reloadForNewBuild(chunkError(), { reload, storage, unsaved: () => true })
		).toBe(false);
		expect(reloads).toBe(0);
		expect(storage.map.size).toBe(0);
		expect(reloadForNewBuild(chunkError(), { reload, storage, unsaved })).toBe(
			true
		);
		expect(reloads).toBe(1);
	});

	test("never reloads for other errors, or without storage", () => {
		let reloads = 0;
		const reload = () => {
			reloads += 1;
		};
		expect(
			reloadForNewBuild(new Error("boom"), {
				reload,
				storage: memory(),
				unsaved,
			})
		).toBe(false);
		const broken = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => undefined,
		};
		expect(
			reloadForNewBuild(chunkError(), { reload, storage: broken, unsaved })
		).toBe(false);
		expect(reloads).toBe(0);
	});
});

describe("hasUnsavedText", () => {
	test("counts filled text boxes and editable elements", () => {
		expect(hasUnsavedText([])).toBe(false);
		expect(hasUnsavedText([{ textContent: "", value: " \n" }])).toBe(false);
		// What React rendered into the box; the player emptied it since.
		expect(hasUnsavedText([{ textContent: "old", value: "" }])).toBe(false);
		expect(hasUnsavedText([{ textContent: null }])).toBe(false);
		expect(hasUnsavedText([{ textContent: "", value: "my post" }])).toBe(true);
		expect(hasUnsavedText([{ textContent: "my post" }])).toBe(true);
	});
});
