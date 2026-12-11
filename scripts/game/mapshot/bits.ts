/**
 * Bit fields of the binary formats the rig reads (TGA, VTF, DXT), in plain
 * arithmetic. For non-negative integers below 2^53, which covers every byte,
 * 16-bit and 32-bit field of those files.
 */

/** `value` moved down by `count` bits (the low bits drop off). */
export const shiftDown = (value: number, count: number): number =>
	Math.floor(value / 2 ** count);

/** The `count` bits of `value` that start at bit `from` (bit 0 is the lowest). */
export const bitField = (value: number, from: number, count: number): number =>
	shiftDown(value, from) % 2 ** count;

/** Whether bit `n` of `value` is set. */
export const hasBit = (value: number, n: number): boolean =>
	bitField(value, n, 1) === 1;
