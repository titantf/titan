import { describe, expect, test } from "bun:test";

import { createGifWriter, lzw, quantize } from "../src/gif";

/** A GIF LZW decoder, here only to read back what the writer wrote. */
function unlzw(bytes: readonly number[], minCodeSize: number): number[] {
	const clear = 2 ** minCodeSize;
	const end = clear + 1;
	let size = minCodeSize + 1;
	let table: number[][] = [];
	const reset = () => {
		table = Array.from({ length: clear }, (_, i) => [i]);
		table.push([], []);
		size = minCodeSize + 1;
	};
	reset();
	const out: number[] = [];
	let bit = 0;
	const read = () => {
		let code = 0;
		for (let i = 0; i < size; i += 1) {
			const byte = bytes[Math.floor(bit / 8)] ?? 0;
			code += (Math.floor(byte / 2 ** (bit % 8)) % 2) * 2 ** i;
			bit += 1;
		}
		return code;
	};
	let previous: number[] | null = null;
	for (;;) {
		const code = read();
		if (code === clear) {
			reset();
			previous = null;
			continue;
		}
		if (code === end) {
			return out;
		}
		let entry: number[];
		if (code < table.length) {
			entry = table[code] as number[];
			if (previous) {
				table.push([...previous, entry[0] as number]);
			}
		} else {
			const prior = previous as number[];
			entry = [...prior, prior[0] as number];
			table.push(entry);
		}
		out.push(...entry);
		previous = entry;
		if (table.length === 2 ** size && size < 12) {
			size += 1;
		}
	}
}

describe("lzw", () => {
	test("reads back as the same indices, past a full code table", () => {
		const indices = new Uint8Array(40_000);
		let seed = 7;
		for (let i = 0; i < indices.length; i += 1) {
			seed = (seed * 48_271) % 2_147_483_647;
			indices[i] = i % 300 < 150 ? seed % 251 : Math.floor(i / 8) % 4;
		}
		expect(unlzw(lzw(indices), 8)).toEqual([...indices]);
	});

	test("reads back a flat frame", () => {
		const flat = new Uint8Array(5000).fill(42);
		expect(unlzw(lzw(flat), 8)).toEqual([...flat]);
	});
});

describe("quantize", () => {
	test("pure colours land on their palette entry", () => {
		const rgba = new Uint8ClampedArray([
			0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255,
		]);
		const indices = quantize(rgba, 4, 1);
		expect([...indices]).toEqual([0, 251, 210, 5]);
	});
});

test("writes a looping GIF89a with a frame per add", async () => {
	const writer = createGifWriter(2, 2, 1 / 15);
	const frame = new Uint8ClampedArray(16).fill(128);
	writer.add(frame);
	writer.add(frame);
	const bytes = new Uint8Array(await writer.finish().arrayBuffer());
	expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe("GIF89a");
	expect(bytes[6]).toBe(2);
	expect(bytes.at(-1)).toBe(0x3b);
	const text = new TextDecoder("latin1").decode(bytes);
	expect(text).toContain("NETSCAPE2.0");
	expect(text.split("!ù").length - 1).toBe(2);
});
