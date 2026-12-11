import { describe, expect, test } from "bun:test";

import {
	generateServerSeed,
	hashSeed,
	pick,
	pickWeighted,
	randomFloat,
	randomHex,
	randomInt,
	roll,
	rollHash,
	rollInt,
	shuffle,
	verifySeed,
} from "./fair";

const HEX16 = /^[0-9a-f]{16}$/u;
const HEX64 = /^[0-9a-f]{64}$/u;

describe("secure RNG", () => {
	test("randomInt stays in [min, max) and covers the range", () => {
		const seen = new Set<number>();
		for (let i = 0; i < 2000; i += 1) {
			const n = randomInt(-3, 3);
			expect(n).toBeGreaterThanOrEqual(-3);
			expect(n).toBeLessThan(3);
			seen.add(n);
		}
		expect([...seen].sort((a, b) => a - b)).toEqual([-3, -2, -1, 0, 1, 2]);
	});

	test("randomInt rejects empty, fractional and oversized ranges", () => {
		expect(() => randomInt(5, 5)).toThrow(RangeError);
		expect(() => randomInt(0, 1.5)).toThrow(RangeError);
		expect(() => randomInt(0, 2 ** 33)).toThrow(RangeError);
	});

	test("randomFloat is in [0, 1)", () => {
		for (let i = 0; i < 1000; i += 1) {
			const f = randomFloat();
			expect(f).toBeGreaterThanOrEqual(0);
			expect(f).toBeLessThan(1);
		}
	});

	test("randomHex has two hex chars per byte", () => {
		expect(randomHex(8)).toMatch(HEX16);
		expect(randomHex()).toHaveLength(64);
	});

	test("pick and shuffle keep the same elements", () => {
		const items = [1, 2, 3, 4, 5];
		expect(items).toContain(pick(items));
		expect(() => pick([])).toThrow(RangeError);
		expect(shuffle(items).sort()).toEqual(items);
		expect(items).toEqual([1, 2, 3, 4, 5]); // not mutated
	});

	test("pickWeighted maps the roll onto cumulative weights", () => {
		const items = ["a", "b", "c"] as const;
		const w = { a: 1, b: 0, c: 3 } as const;
		const weight = (x: (typeof items)[number]) => w[x];
		expect(pickWeighted(items, weight, 0)).toBe("a");
		expect(pickWeighted(items, weight, 0.2499)).toBe("a");
		expect(pickWeighted(items, weight, 0.25)).toBe("c");
		// Never lands on a zero-weight item, even at the upper edge.
		expect(pickWeighted(items, weight, 0.999_999_999)).toBe("c");
		expect(() => pickWeighted(items, () => 0)).toThrow(RangeError);
		expect(() => pickWeighted(items, () => -1)).toThrow(RangeError);
	});
});

describe("provably fair", () => {
	const serverSeed = "a".repeat(64);
	const clientSeed = "client";

	test("hash commits to the server seed", () => {
		const seed = generateServerSeed();
		expect(seed).toMatch(HEX64);
		const hash = hashSeed(seed);
		expect(hash).toMatch(HEX64);
		expect(verifySeed(seed, hash)).toBe(true);
		expect(verifySeed(seed, hash.toUpperCase())).toBe(true);
		expect(verifySeed(generateServerSeed(), hash)).toBe(false);
	});

	test("rolls are deterministic per (serverSeed, clientSeed, nonce)", () => {
		const a = roll(serverSeed, clientSeed, 1);
		expect(roll(serverSeed, clientSeed, 1)).toBe(a);
		expect(roll(serverSeed, clientSeed, 2)).not.toBe(a);
		expect(roll(serverSeed, "other", 1)).not.toBe(a);
		expect(a).toBeGreaterThanOrEqual(0);
		expect(a).toBeLessThan(1);
		// First 52 bits of HMAC-SHA256(serverSeed, "client:1").
		const hex = rollHash(serverSeed, clientSeed, 1).slice(0, 13);
		expect(a).toBe(Number.parseInt(hex, 16) / 2 ** 52);
	});

	test("rollInt is an integer below max", () => {
		for (let nonce = 0; nonce < 200; nonce += 1) {
			const n = rollInt(serverSeed, clientSeed, nonce, 37);
			expect(Number.isInteger(n)).toBe(true);
			expect(n).toBeGreaterThanOrEqual(0);
			expect(n).toBeLessThan(37);
		}
	});
});
