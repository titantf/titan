import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	type EffectFilm,
	watchFilm,
} from "@/components/flair/unusual-recorder";

const STYLES = join(import.meta.dir, "../..");
const RULE = /([^{}]+)\{([^{}]*)\}/g;
const COMMENT = /\/\*[\s\S]*?\*\//g;
const IN_LISTS = '[data-flair-context="list"]';
/** After a comma that starts a new selector, not one inside brackets. */
const NEXT_SELECTOR = /,\s*(?=\[|\.)(?![^()]*\))/;

/** The keyframes that play a sheet, and the one property each sets. */
const SHEET_KEYFRAMES =
	/@keyframes (look-rows?) \{\s*to \{\s*([\w-]+):[^;]*;\s*\}\s*\}/g;

/** What an avatar gets and loses as it scrolls by. */
const PLAYING_MARK = /data-(playing|moving)/;

/** Every selector that holds something in a list still. */
const heldStill = (sheet: string): string[] =>
	[
		...readFileSync(join(STYLES, sheet), "utf8")
			.replace(COMMENT, "")
			.matchAll(RULE),
	]
		.filter(([, , body]) => body?.includes("animation-play-state: paused"))
		.flatMap(([, selectors]) => (selectors ?? "").split(NEXT_SELECTOR))
		.filter((selector) => selector.includes(IN_LISTS));

describe("avatars move in lists too (#1996)", () => {
	test("no style sheet holds what is on an avatar still", () => {
		const held = [
			"backdrops-lists.css",
			"flair-motion.css",
			"flair-theme-living.css",
		].flatMap(heldStill);
		expect(held.length).toBeGreaterThan(0);
		for (const selector of held) {
			expect(selector).toContain(":not(.flair-avatar *");
		}
	});

	test("what plays a sheet only moves a layer: no style work per frame", () => {
		const sheet = readFileSync(join(STYLES, "flair-motion.css"), "utf8");
		const moved = [...sheet.matchAll(SHEET_KEYFRAMES)].map(([, name, set]) => [
			name,
			set,
		]);
		expect(moved).toEqual([
			["look-row", "transform"],
			["look-rows", "translate"],
		]);
	});

	test("no :has() looks for a playing avatar: each one that scrolls by would restyle the page", () => {
		const selectors = [
			...readFileSync(join(STYLES, "flair-avatar.css"), "utf8")
				.replace(COMMENT, "")
				.matchAll(RULE),
		].map(([, selector]) => selector ?? "");
		expect(selectors.some((one) => one.includes("[data-moving]"))).toBe(true);
		for (const selector of selectors.filter((one) => one.includes(":has("))) {
			expect(selector).not.toMatch(PLAYING_MARK);
		}
	});
});

/** A canvas that takes every drawing and draws nothing. */
const ink = () =>
	new Proxy({ canvas: { height: 0, width: 0 } } as Record<string, unknown>, {
		get: (own, name: string) =>
			name in own
				? own[name]
				: () => ({ addColorStop: () => undefined, width: 1 }),
		set: (own, name: string, value) => {
			own[name] = value;
			return true;
		},
	});

describe("the film of an effect (#1996)", () => {
	const before = new Map<string, PropertyDescriptor | undefined>();
	let sheets = 0;
	/** The player goes to another page. */
	let leaving = false;
	const heard = new Set<() => void>();
	const stubs: Record<string, unknown> = {
		document: {
			createElement: () => ({
				getContext: ink,
				toBlob: (done: (file: Blob) => void) => {
					sheets += 1;
					done(new Blob(["sheet"]));
				},
			}),
			documentElement: { hasAttribute: () => leaving },
		},
		Image: class {
			src = "";
			decode() {
				return Promise.resolve(this.src);
			}
		},
		MutationObserver: class {
			readonly #tell: () => void;
			constructor(tell: () => void) {
				this.#tell = tell;
			}
			disconnect() {
				heard.delete(this.#tell);
			}
			observe() {
				heard.add(this.#tell);
			}
		},
		window: { setTimeout: (run: () => void) => setTimeout(run, 0) },
	};
	beforeAll(() => {
		for (const [name, value] of Object.entries(stubs)) {
			before.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
			Object.defineProperty(globalThis, name, {
				configurable: true,
				value,
				writable: true,
			});
		}
	});
	afterAll(() => {
		for (const [name, own] of before) {
			if (own) {
				Object.defineProperty(globalThis, name, own);
			} else {
				Reflect.deleteProperty(globalThis, name);
			}
		}
	});

	const shown = (id: Parameters<typeof watchFilm>[0]) =>
		new Promise<EffectFilm>((resolve) => {
			watchFilm(id, resolve);
		});

	test("is made once for everyone who wears it", async () => {
		const [one, other] = await Promise.all([
			shown("open-jar"),
			shown("open-jar"),
		]);
		expect(one.address).toStartWith("blob:");
		expect(one.frames % 8).toBe(0);
		expect(other).toBe(one);
		// Later on the page: at once, the same one.
		expect(await shown("open-jar")).toBe(one);
		expect(sheets).toBe(1);
	});

	test("is not made for an avatar that is gone before its turn", async () => {
		const first = shown("circling-doves");
		watchFilm("sticky-halo", () => {
			throw new Error("nobody waits for it");
		})();
		await first;
		await shown("ghost-conga");
		expect(sheets).toBe(3);
	});

	test("waits while the player goes to another page (#4584)", async () => {
		leaving = true;
		const film = shown("foul-balls");
		await new Promise((resolve) => {
			setTimeout(resolve, 50);
		});
		expect(sheets).toBe(3);
		leaving = false;
		for (const tell of [...heard]) {
			tell();
		}
		await film;
		expect(sheets).toBe(4);
		expect(heard.size).toBe(0);
	});
});
