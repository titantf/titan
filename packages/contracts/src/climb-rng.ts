// biome-ignore-all lint/suspicious/noBitwiseOperators: a seeded hash and PRNG need 32-bit integer maths.

export function hash32(text: string): number {
	let h = 2_166_136_261;
	for (let i = 0; i < text.length; i += 1) {
		h = Math.imul(h ^ text.charCodeAt(i), 16_777_619);
	}
	return h >>> 0;
}

/** mulberry32: small, fast and the same on every browser. */
export function rng(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d_2b_79_f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
}
