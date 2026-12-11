import { createHash, createHmac } from "node:crypto";

/* ------------------------------ secure RNG -------------------------------- */

const UINT32_RANGE = 0x1_00_00_00_00;

function randomUint32(): number {
	const buf = new Uint32Array(1);
	crypto.getRandomValues(buf);
	return buf[0] ?? 0;
}

/** Uniform float in [0, 1) with 53 bits of entropy. */
export function randomFloat(): number {
	const buf = new Uint32Array(2);
	crypto.getRandomValues(buf);
	const hi = Math.floor((buf[0] ?? 0) / 32); // top 27 bits
	const lo = Math.floor((buf[1] ?? 0) / 64); // top 26 bits
	return (hi * 67_108_864 + lo) / 9_007_199_254_740_992;
}

/**
 * Uniform integer in [min, max) (max exclusive), unbiased (rejection sampling).
 * The range must be ≤ 2^32.
 */
export function randomInt(min: number, max: number): number {
	if (!(Number.isSafeInteger(min) && Number.isSafeInteger(max)) || max <= min) {
		throw new RangeError(`randomInt: invalid range [${min}, ${max})`);
	}
	const range = max - min;
	if (range > UINT32_RANGE) {
		throw new RangeError("randomInt: range must be <= 2^32");
	}
	const limit = UINT32_RANGE - (UINT32_RANGE % range);
	let value = randomUint32();
	while (value >= limit) {
		value = randomUint32();
	}
	return min + (value % range);
}

/** Random hex string of `bytes` bytes. */
export function randomHex(bytes = 32): string {
	const buf = new Uint8Array(bytes);
	crypto.getRandomValues(buf);
	return Buffer.from(buf).toString("hex");
}

/** Pick one element uniformly. Throws on empty arrays. */
export function pick<T>(items: readonly T[]): T {
	if (items.length === 0) {
		throw new RangeError("pick: empty array");
	}
	return items[randomInt(0, items.length)] as T;
}

/**
 * Pick one element with probability proportional to `weight(item)`.
 * Weights must be finite and >= 0 with a positive sum.
 * Pass `rand` (a float in [0,1)) to make the choice provably fair.
 */
export function pickWeighted<T>(
	items: readonly T[],
	weight: (item: T) => number,
	rand: number = randomFloat()
): T {
	let total = 0;
	const weights = items.map((item) => {
		const w = weight(item);
		if (!Number.isFinite(w) || w < 0) {
			throw new RangeError("pickWeighted: weights must be finite and >= 0");
		}
		total += w;
		return w;
	});
	if (total <= 0) {
		throw new RangeError("pickWeighted: total weight must be > 0");
	}
	let target = rand * total;
	for (let i = 0; i < items.length; i += 1) {
		target -= weights[i] ?? 0;
		if (target < 0) {
			return items[i] as T;
		}
	}
	// Floating point edge: return the last item with positive weight.
	for (let i = items.length - 1; i >= 0; i -= 1) {
		if ((weights[i] ?? 0) > 0) {
			return items[i] as T;
		}
	}
	throw new RangeError("pickWeighted: unreachable");
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle<T>(items: readonly T[]): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = randomInt(0, i + 1);
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}

/* ----------------------------- provably fair ------------------------------ */
/*
 * Flow: before a round, generate `serverSeed` and publish `hashSeed(serverSeed)`.
 * The player supplies (or is assigned) a `clientSeed`; each roll uses an
 * incrementing `nonce`. After the round reveal `serverSeed`; anyone can verify
 * `hashSeed(serverSeed) === publishedHash` and recompute `roll(...)`.
 */

/** 32 random bytes as hex. Keep secret until the round ends. */
export const generateServerSeed = (): string => randomHex(32);

/** 16 random bytes as hex — default client seed if the user did not supply one. */
export const generateClientSeed = (): string => randomHex(16);

/** sha256(serverSeed) as hex — publish before the round. */
export const hashSeed = (serverSeed: string): string =>
	createHash("sha256").update(serverSeed).digest("hex");

/** HMAC-SHA256(key = serverSeed, message = `${clientSeed}:${nonce}`) hex digest. */
export const rollHash = (
	serverSeed: string,
	clientSeed: string,
	nonce: number
): string =>
	createHmac("sha256", serverSeed)
		.update(`${clientSeed}:${nonce}`)
		.digest("hex");

/**
 * Deterministic float in [0, 1): first 52 bits (13 hex chars) of
 * HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}`) divided by 2^52.
 */
export function roll(
	serverSeed: string,
	clientSeed: string,
	nonce: number
): number {
	const hex = rollHash(serverSeed, clientSeed, nonce).slice(0, 13);
	return Number.parseInt(hex, 16) / 2 ** 52;
}

/** Deterministic integer in [0, max). */
export const rollInt = (
	serverSeed: string,
	clientSeed: string,
	nonce: number,
	max: number
): number => Math.floor(roll(serverSeed, clientSeed, nonce) * max);

/** Verify a revealed seed against the published hash. */
export const verifySeed = (
	serverSeed: string,
	publishedHash: string
): boolean => hashSeed(serverSeed) === publishedHash.toLowerCase();
