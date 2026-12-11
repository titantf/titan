/// <reference types="bun" />

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { SfxName } from "./sfx";
import {
	isSfxMuted,
	playSfx,
	rarityTier,
	revealSfxFor,
	setSfxMuted,
} from "./sfx";

const g = globalThis as unknown as Record<string, unknown>;

function mockStorage() {
	const store = new Map<string, string>();
	return {
		clear: () => store.clear(),
		getItem: (key: string) => store.get(key) ?? null,
		key: (i: number) => [...store.keys()][i] ?? null,
		get length() {
			return store.size;
		},
		removeItem: (key: string) => {
			store.delete(key);
		},
		setItem: (key: string, value: string) => {
			store.set(key, String(value));
		},
	};
}

const ALL: SfxName[] = [
	"crateRattle",
	"crateBurst",
	"reveal",
	"revealHigh",
	"revealTop",
	"tick",
	"coin",
	"purchase",
	"purchaseBig",
];

describe("rarityTier", () => {
	test("low tier: Common to Rare", () => {
		for (const q of ["Common", "Uncommon", "Rare"]) {
			expect(rarityTier(q)).toBe(0);
		}
	});
	test("high tier: Epic to Mythic", () => {
		for (const q of ["Epic", "Legendary", "Mythic"]) {
			expect(rarityTier(q)).toBe(1);
		}
	});
	test("top tier: Sacred to Titanium", () => {
		for (const q of ["Sacred", "Exotic", "Corrupted", "Lost", "Titanium"]) {
			expect(rarityTier(q)).toBe(2);
		}
	});
	test("case-insensitive; unknown and empty are low", () => {
		expect(rarityTier("legendary")).toBe(1);
		expect(rarityTier("SACRED")).toBe(2);
		expect(rarityTier("Shiny")).toBe(0);
		expect(rarityTier("")).toBe(0);
		expect(rarityTier(null)).toBe(0);
		expect(rarityTier(undefined)).toBe(0);
	});
});

describe("revealSfxFor", () => {
	test("maps tiers to reveal sounds", () => {
		expect(revealSfxFor("Rare")).toBe("reveal");
		expect(revealSfxFor("Epic")).toBe("revealHigh");
		expect(revealSfxFor("Mythic")).toBe("revealHigh");
		expect(revealSfxFor("Sacred")).toBe("revealTop");
		expect(revealSfxFor("Titanium")).toBe("revealTop");
		expect(revealSfxFor(null)).toBe("reveal");
	});
});

describe("mute setting", () => {
	let saved: unknown;
	beforeEach(() => {
		saved = g.localStorage;
		g.localStorage = mockStorage();
	});
	afterEach(() => {
		g.localStorage = saved;
	});

	test("on by default when the viewer never chose", () => {
		expect(isSfxMuted()).toBe(false);
	});

	test("persists the choice as on/off under hype:sfx", () => {
		setSfxMuted(true);
		expect((g.localStorage as Storage).getItem("hype:sfx")).toBe("off");
		expect(isSfxMuted()).toBe(true);
		setSfxMuted(false);
		expect((g.localStorage as Storage).getItem("hype:sfx")).toBe("on");
		expect(isSfxMuted()).toBe(false);
	});

	test("ignores junk values", () => {
		(g.localStorage as Storage).setItem("hype:sfx", "maybe");
		expect(isSfxMuted()).toBe(false);
	});

	test("survives storage that throws", () => {
		g.localStorage = {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("blocked");
			},
		};
		expect(() => setSfxMuted(true)).not.toThrow();
		expect(isSfxMuted()).toBe(false);
	});
});

describe("playSfx", () => {
	test("is a safe no-op without Web Audio", () => {
		for (const name of ALL) {
			expect(() => playSfx(name)).not.toThrow();
			expect(() => playSfx(name, { pitch: 1.2, volume: 0.5 })).not.toThrow();
		}
	});

	test("is a safe no-op with a window but no AudioContext", () => {
		const hadWindow = "window" in g;
		const savedWindow = g.window;
		g.window = {};
		try {
			for (const name of ALL) {
				expect(() => playSfx(name)).not.toThrow();
			}
		} finally {
			if (hadWindow) {
				g.window = savedWindow;
			} else {
				Reflect.deleteProperty(g, "window");
			}
		}
	});
});
