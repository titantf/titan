import { describe, expect, test } from "bun:test";

import type { IdbSlot } from "@/lib/idb-slot";

import {
	createRenderStore,
	RENDER_KEPT_MS,
	type RenderedFile,
} from "./render-store";

function memorySlot(limit = Number.POSITIVE_INFINITY) {
	let kept: RenderedFile | null = null;
	const slot: IdbSlot<RenderedFile> = {
		read: () => Promise.resolve(kept),
		write: (file) => {
			if (file && file.blob.size > limit) {
				return Promise.reject(new Error("QuotaExceededError"));
			}
			kept = file;
			return Promise.resolve();
		},
	};
	return slot;
}

const film = (name: string, made: number, bytes = 4): RenderedFile => ({
	blob: new Blob([new Uint8Array(bytes)]),
	made,
	name,
});

describe("the last Studio render", () => {
	test("is offered again, and the next render replaces it", async () => {
		const store = createRenderStore(memorySlot());
		expect(await store.last(0, null)).toBeNull();
		await store.keep(film("scout.webm", 1000));
		expect((await store.last(2000, null))?.name).toBe("scout.webm");
		await store.keep(film("medic.gif", 3000));
		expect((await store.last(4000, null))?.name).toBe("medic.gif");
	});

	test("is gone once removed", async () => {
		const store = createRenderStore(memorySlot());
		await store.keep(film("scout.webm", 1000));
		await store.forget();
		expect(await store.last(2000, null)).toBeNull();
	});

	test("is dropped after a week", async () => {
		const store = createRenderStore(memorySlot());
		await store.keep(film("scout.webm", 1000));
		expect(await store.last(1000 + RENDER_KEPT_MS, null)).not.toBeNull();
		expect(await store.last(1001 + RENDER_KEPT_MS, null)).toBeNull();
		expect(await store.last(1000, null)).toBeNull();
	});

	test("one too large to keep fails nothing and leaves no older one", async () => {
		const store = createRenderStore(memorySlot(10));
		await store.keep(film("scout.webm", 1000));
		await store.keep(film("long.webm", 2000, 11));
		expect(await store.last(3000, null)).toBeNull();
	});

	test("is offered only to the player who made it", async () => {
		const store = createRenderStore(memorySlot());
		await store.keep({ ...film("scout.webm", 1000), account: "a" });
		expect(await store.last(2000, "b")).toBeNull();
		expect(await store.last(2000, null)).toBeNull();
		expect((await store.last(2000, "a"))?.name).toBe("scout.webm");
	});

	test("one made while signed out is offered after signing in", async () => {
		const store = createRenderStore(memorySlot());
		await store.keep(film("scout.webm", 1000));
		expect((await store.last(2000, "a"))?.name).toBe("scout.webm");
	});

	test("a browser without storage fails nothing", async () => {
		const store = createRenderStore({
			read: () => Promise.resolve(null),
			write: () => Promise.reject(new Error("off")),
		});
		await store.keep(film("scout.webm", 1000));
		await store.forget();
		expect(await store.last(2000, null)).toBeNull();
	});
});
