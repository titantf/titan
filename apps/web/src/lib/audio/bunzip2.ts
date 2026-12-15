// A small bzip2 decoder. FastDL (zeus.titan.tf, docs/ops/fastdl.md) keeps
// every game file only as `<file>.bz2`, so the item sound route
// (app/item-sounds) unpacks an item's .mp3 before a browser can play it.
// Written from the bzip2 format: Huffman + MTF + RLE2 per block, the inverse
// Burrows-Wheeler transform, then the RLE1 runs. Concatenated streams are
// joined. CRCs are not checked: the files come from our own bucket over TLS.
// biome-ignore-all lint/suspicious/noBitwiseOperators: bzip2 is a bit format; reading bits and packing the BWT links needs shifts and masks.

const BLOCK_MAGIC_HI = 0x31_41_59;
const BLOCK_MAGIC_LO = 0x26_53_59;
const END_MAGIC_HI = 0x17_72_45;
const END_MAGIC_LO = 0x38_50_90;
const MAX_GROUPS = 6;
const MAX_CODE_LEN = 20;
const GROUP_SIZE = 50;
const RUN_A = 0;
const RUN_B = 1;

export class Bzip2Error extends Error {
	override name = "Bzip2Error";
}

class BitReader {
	private bit = 0;
	private pos = 0;
	private readonly bytes: Uint8Array;

	constructor(bytes: Uint8Array) {
		this.bytes = bytes;
	}

	get done(): boolean {
		return this.pos >= this.bytes.length;
	}

	read(n: number): number {
		let out = 0;
		for (let i = 0; i < n; i += 1) {
			if (this.pos >= this.bytes.length) {
				throw new Bzip2Error("Unexpected end of data");
			}
			const byte = this.bytes[this.pos] ?? 0;
			out = out * 2 + ((byte >> (7 - this.bit)) & 1);
			this.bit += 1;
			if (this.bit === 8) {
				this.bit = 0;
				this.pos += 1;
			}
		}
		return out;
	}

	/** Skips to the next whole byte (between concatenated streams). */
	align(): void {
		if (this.bit !== 0) {
			this.bit = 0;
			this.pos += 1;
		}
	}
}

interface HuffmanTable {
	base: Int32Array;
	limit: Int32Array;
	minLen: number;
	perm: Int32Array;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the canonical Huffman table is built in the format's fixed passes; splitting them hides the order.
function huffmanTable(lengths: Uint8Array, alphaSize: number): HuffmanTable {
	let minLen = MAX_CODE_LEN;
	let maxLen = 0;
	for (let i = 0; i < alphaSize; i += 1) {
		const len = lengths[i] ?? 0;
		minLen = Math.min(minLen, len);
		maxLen = Math.max(maxLen, len);
	}
	const perm = new Int32Array(alphaSize);
	let pp = 0;
	for (let len = minLen; len <= maxLen; len += 1) {
		for (let s = 0; s < alphaSize; s += 1) {
			if (lengths[s] === len) {
				perm[pp] = s;
				pp += 1;
			}
		}
	}
	const base = new Int32Array(MAX_CODE_LEN + 2);
	for (let s = 0; s < alphaSize; s += 1) {
		base[(lengths[s] ?? 0) + 1] = (base[(lengths[s] ?? 0) + 1] ?? 0) + 1;
	}
	for (let i = 1; i < base.length; i += 1) {
		base[i] = (base[i] ?? 0) + (base[i - 1] ?? 0);
	}
	const limit = new Int32Array(MAX_CODE_LEN + 1).fill(-1);
	let vec = 0;
	for (let len = minLen; len <= maxLen; len += 1) {
		vec += (base[len + 1] ?? 0) - (base[len] ?? 0);
		limit[len] = vec - 1;
		vec *= 2;
	}
	for (let len = minLen + 1; len <= maxLen; len += 1) {
		base[len] = ((limit[len - 1] ?? 0) + 1) * 2 - (base[len] ?? 0);
	}
	return { base, limit, minLen, perm };
}

function readSymbol(bits: BitReader, table: HuffmanTable): number {
	let len = table.minLen;
	let code = bits.read(len);
	while (code > (table.limit[len] ?? -1)) {
		len += 1;
		if (len > MAX_CODE_LEN) {
			throw new Bzip2Error("Bad Huffman code");
		}
		code = code * 2 + bits.read(1);
	}
	const at = code - (table.base[len] ?? 0);
	if (at < 0 || at >= table.perm.length) {
		throw new Bzip2Error("Bad Huffman code");
	}
	return table.perm[at] ?? 0;
}

/** Symbols in use: 16 groups of 16 bytes, each group behind one bit. */
function readSymbolMap(bits: BitReader): number[] {
	const used: number[] = [];
	const groups = bits.read(16);
	for (let g = 0; g < 16; g += 1) {
		if (groups & (0x80_00 >> g)) {
			const inGroup = bits.read(16);
			for (let b = 0; b < 16; b += 1) {
				if (inGroup & (0x80_00 >> b)) {
					used.push(g * 16 + b);
				}
			}
		}
	}
	if (used.length === 0) {
		throw new Bzip2Error("Block uses no symbols");
	}
	return used;
}

function readSelectors(bits: BitReader, groups: number): Uint8Array {
	const count = bits.read(15);
	if (count < 1) {
		throw new Bzip2Error("Block has no selectors");
	}
	const mtf = Array.from({ length: groups }, (_, i) => i);
	const selectors = new Uint8Array(count);
	for (let i = 0; i < count; i += 1) {
		let j = 0;
		while (bits.read(1)) {
			j += 1;
			if (j >= groups) {
				throw new Bzip2Error("Bad selector");
			}
		}
		const value = mtf[j] ?? 0;
		mtf.splice(j, 1);
		mtf.unshift(value);
		selectors[i] = value;
	}
	return selectors;
}

function readTables(
	bits: BitReader,
	groups: number,
	alphaSize: number
): HuffmanTable[] {
	const tables: HuffmanTable[] = [];
	for (let t = 0; t < groups; t += 1) {
		const lengths = new Uint8Array(alphaSize);
		let len = bits.read(5);
		for (let s = 0; s < alphaSize; s += 1) {
			for (;;) {
				if (len < 1 || len > MAX_CODE_LEN) {
					throw new Bzip2Error("Bad code length");
				}
				if (!bits.read(1)) {
					break;
				}
				len += bits.read(1) ? -1 : 1;
			}
			lengths[s] = len;
		}
		tables.push(huffmanTable(lengths, alphaSize));
	}
	return tables;
}

/** Decodes one block (after its magic) and appends its bytes to `out`. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one block is one pass over shared state (runs, MTF list, counts, links), as the format lays it out.
function readBlock(bits: BitReader, blockSize: number, out: Output): void {
	bits.read(16);
	bits.read(16); // block CRC, not checked
	if (bits.read(1)) {
		throw new Bzip2Error("Randomised blocks are not supported");
	}
	const origPtr = bits.read(24);
	const used = readSymbolMap(bits);
	const alphaSize = used.length + 2;
	const groups = bits.read(3);
	if (groups < 2 || groups > MAX_GROUPS) {
		throw new Bzip2Error("Bad number of Huffman groups");
	}
	const selectors = readSelectors(bits, groups);
	const tables = readTables(bits, groups, alphaSize);

	const mtf = used.slice();
	const counts = new Int32Array(256);
	const tt = new Int32Array(blockSize);
	const eob = alphaSize - 1;
	let n = 0;
	let run = 0;
	let runWeight = 1;
	let groupLeft = 0;
	let selector = 0;
	let table = tables[0] as HuffmanTable;
	for (;;) {
		if (groupLeft === 0) {
			if (selector >= selectors.length) {
				throw new Bzip2Error("Ran out of selectors");
			}
			table = tables[selectors[selector] ?? 0] as HuffmanTable;
			selector += 1;
			groupLeft = GROUP_SIZE;
		}
		groupLeft -= 1;
		const sym = readSymbol(bits, table);
		if (sym === RUN_A || sym === RUN_B) {
			run += (sym === RUN_A ? 1 : 2) * runWeight;
			runWeight *= 2;
			if (run > blockSize) {
				throw new Bzip2Error("Run too long");
			}
			continue;
		}
		if (run > 0) {
			const byte = mtf[0] ?? 0;
			if (n + run > blockSize) {
				throw new Bzip2Error("Block too long");
			}
			counts[byte] = (counts[byte] ?? 0) + run;
			tt.fill(byte, n, n + run);
			n += run;
			run = 0;
			runWeight = 1;
		}
		if (sym === eob) {
			break;
		}
		const index = sym - 1;
		const byte = mtf[index] ?? 0;
		mtf.splice(index, 1);
		mtf.unshift(byte);
		if (n >= blockSize) {
			throw new Bzip2Error("Block too long");
		}
		counts[byte] = (counts[byte] ?? 0) + 1;
		tt[n] = byte;
		n += 1;
	}
	if (origPtr >= n) {
		throw new Bzip2Error("Bad origin pointer");
	}

	// Inverse BWT: the low byte of tt[i] holds the symbol, the rest the link.
	const start = new Int32Array(256);
	for (let b = 0, sum = 0; b < 256; b += 1) {
		start[b] = sum;
		sum += counts[b] ?? 0;
	}
	for (let i = 0; i < n; i += 1) {
		const byte = (tt[i] ?? 0) & 0xff;
		const at = start[byte] ?? 0;
		tt[at] = (tt[at] ?? 0) | (i << 8);
		start[byte] = at + 1;
	}

	// Walk the links and undo RLE1 (four equal bytes, then a repeat count).
	let pos = (tt[origPtr] ?? 0) >> 8;
	let last = -1;
	let same = 0;
	for (let i = 0; i < n; i += 1) {
		const entry = tt[pos] ?? 0;
		const byte = entry & 0xff;
		pos = entry >> 8;
		if (same === 4) {
			out.repeat(last, byte);
			same = 0;
			last = -1;
			continue;
		}
		out.push(byte);
		if (byte === last) {
			same += 1;
		} else {
			last = byte;
			same = 1;
		}
	}
}

/** A growing byte buffer. */
class Output {
	private buf = new Uint8Array(1 << 16);
	length = 0;
	private readonly max: number;

	constructor(max: number) {
		this.max = max;
	}

	private room(extra: number): void {
		const need = this.length + extra;
		if (need > this.max) {
			throw new Bzip2Error("Output is larger than allowed");
		}
		if (need <= this.buf.length) {
			return;
		}
		let size = this.buf.length * 2;
		while (size < need) {
			size *= 2;
		}
		const next = new Uint8Array(Math.min(size, Math.max(need, this.max)));
		next.set(this.buf.subarray(0, this.length));
		this.buf = next;
	}

	push(byte: number): void {
		this.room(1);
		this.buf[this.length] = byte;
		this.length += 1;
	}

	repeat(byte: number, count: number): void {
		if (count === 0) {
			return;
		}
		this.room(count);
		this.buf.fill(byte, this.length, this.length + count);
		this.length += count;
	}

	bytes(): Uint8Array {
		return this.buf.slice(0, this.length);
	}
}

/**
 * Unpacks bzip2 data. `maxBytes` caps the output (a guard against a file
 * that unpacks to far more than an item sound ever is).
 */
export function bunzip2(input: Uint8Array, maxBytes = 64 << 20): Uint8Array {
	const bits = new BitReader(input);
	const out = new Output(maxBytes);
	let streams = 0;
	while (!bits.done) {
		if (
			bits.read(8) !== 0x42 ||
			bits.read(8) !== 0x5a ||
			bits.read(8) !== 0x68
		) {
			if (streams > 0) {
				break; // trailing bytes after the last stream
			}
			throw new Bzip2Error("Not bzip2 data");
		}
		const level = bits.read(8) - 0x30;
		if (level < 1 || level > 9) {
			throw new Bzip2Error("Bad block size");
		}
		const blockSize = level * 100_000;
		for (;;) {
			const hi = bits.read(24);
			const lo = bits.read(24);
			if (hi === BLOCK_MAGIC_HI && lo === BLOCK_MAGIC_LO) {
				readBlock(bits, blockSize, out);
				continue;
			}
			if (hi === END_MAGIC_HI && lo === END_MAGIC_LO) {
				bits.read(32); // stream CRC
				break;
			}
			throw new Bzip2Error("Bad block header");
		}
		bits.align();
		streams += 1;
	}
	return out.bytes();
}
