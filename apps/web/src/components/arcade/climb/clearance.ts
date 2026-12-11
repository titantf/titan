/**
 * A Climb map's clearance grid: which half-metre cells of the real TF2 map
 * hold something drawn (a wall, a roof, a prop, the ground, water). The
 * grid is written from the map's own triangles by
 * scripts/climb/voxelize-maps.ts, so the tower can be stood where neither
 * the climber nor a crate is inside the map. Map space, metres, y up. No
 * three.js and no drawing in here.
 */

// biome-ignore-all lint/suspicious/noBitwiseOperators: the grid is one bit per cell, read with shifts and masks.

export type Vec3 = readonly [number, number, number];

/** An upright box: its low and high corners. */
export interface Box {
	max: Vec3;
	min: Vec3;
}

export interface Clearance {
	/** One bit a cell, a column (x, z) at a time, bottom to top. */
	bits: Uint8Array;
	/** Edge of a cell, in metres. */
	cell: number;
	/** How far up its top cell each column's drawn top reaches, in 255ths
	 * of a cell (x * nz + z): the ground's exact height, not a cell's. */
	heights: Uint8Array;
	/** The low corner of the grid, in map space. */
	origin: Vec3;
	/** Cells along x, y and z. */
	size: readonly [number, number, number];
	/** The highest filled cell of each column (x * nz + z), or -1. */
	tops: Int16Array;
}

const MAGIC = 0x52_4c_43_54;
const VERSION = 2;
const HEADER_BYTES = 32;
/** Kept off the faces of a box, so touching a cell's wall is not inside. */
const SKIN = 1e-4;

/** The grid's file path under the site, for a map id. */
/** True when cell `bit` of a one-bit-per-cell grid is filled. */
export function cellFilled(bits: Uint8Array, bit: number): boolean {
	return (((bits[bit >> 3] as number) >> (bit & 7)) & 1) === 1;
}

/** Marks cell `bit` of a one-bit-per-cell grid as filled. */
export function fillCell(bits: Uint8Array, bit: number): void {
	bits[bit >> 3] = (bits[bit >> 3] as number) | (1 << (bit & 7));
}

export function clearanceUrl(map: string): string {
	return `/arcade/climb/clearance/${map}.bin`;
}

function columnTops(
	bits: Uint8Array,
	size: Clearance["size"]
): Clearance["tops"] {
	const [nx, ny, nz] = size;
	const tops = new Int16Array(nx * nz).fill(-1);
	for (let column = 0; column < nx * nz; column += 1) {
		const start = column * ny;
		let bit = start + ny - 1;
		while (bit >= start) {
			const byte = bits[bit >> 3] as number;
			if (byte === 0) {
				// An empty byte: none of its lower bits is set either.
				bit = (bit & ~7) - 1;
			} else if ((byte >> (bit & 7)) & 1) {
				tops[column] = bit - start;
				break;
			} else {
				bit -= 1;
			}
		}
	}
	return tops;
}

/** Reads a grid file's bytes (after gunzip). */
export function parseClearance(bytes: Uint8Array): Clearance {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (
		view.getUint32(0, true) !== MAGIC ||
		view.getUint32(4, true) !== VERSION
	) {
		throw new Error("Not a Climb clearance grid");
	}
	const cell = view.getFloat32(8, true);
	const origin: Vec3 = [
		view.getFloat32(12, true),
		view.getFloat32(16, true),
		view.getFloat32(20, true),
	];
	const size = [
		view.getUint16(24, true),
		view.getUint16(26, true),
		view.getUint16(28, true),
	] as const;
	const columns = size[0] * size[2];
	const heights = bytes.subarray(HEADER_BYTES, HEADER_BYTES + columns);
	const bits = bytes.subarray(HEADER_BYTES + columns);
	if (bits.length < Math.ceil((size[0] * size[1] * size[2]) / 8)) {
		throw new Error("The clearance grid is cut short");
	}
	return { bits, cell, heights, origin, size, tops: columnTops(bits, size) };
}

/** A grid as its file's bytes (before gzip). */
export function packClearance(
	grid: Pick<Clearance, "bits" | "cell" | "heights" | "origin" | "size">
): Uint8Array {
	const out = new Uint8Array(
		HEADER_BYTES + grid.heights.length + grid.bits.length
	);
	const view = new DataView(out.buffer);
	view.setUint32(0, MAGIC, true);
	view.setUint32(4, VERSION, true);
	view.setFloat32(8, grid.cell, true);
	for (let i = 0; i < 3; i += 1) {
		view.setFloat32(12 + i * 4, grid.origin[i] as number, true);
		view.setUint16(24 + i * 2, grid.size[i] as number, true);
	}
	out.set(grid.heights, HEADER_BYTES);
	out.set(grid.bits, HEADER_BYTES + grid.heights.length);
	return out;
}

/** A map whose grid the site does not serve (a build without the map data). */
export class MissingClearance extends Error {
	constructor(map: string) {
		super(`No clearance grid for ${map}`);
		this.name = "MissingClearance";
	}
}

/** Fetches and unpacks a map's grid in the browser. */
export async function fetchClearance(map: string): Promise<Clearance> {
	const answer = await fetch(clearanceUrl(map));
	if (answer.status === 404) {
		throw new MissingClearance(map);
	}
	if (!(answer.ok && answer.body)) {
		throw new Error(`No clearance grid for ${map}`);
	}
	const plain = answer.body.pipeThrough(new DecompressionStream("gzip"));
	return parseClearance(
		new Uint8Array(await new Response(plain).arrayBuffer())
	);
}

/** The y of the grid's top: everything above it is open sky. */
export function skyAbove(grid: Clearance): number {
	return grid.origin[1] + grid.size[1] * grid.cell;
}

/** The cells a span of one axis touches, low and high, not clamped. */
function cells(grid: Clearance, axis: 0 | 1 | 2, low: number, high: number) {
	const from = Math.floor((low + SKIN - grid.origin[axis]) / grid.cell);
	const to = Math.floor((high - SKIN - grid.origin[axis]) / grid.cell);
	return [from, Math.max(from, to)] as const;
}

/**
 * Whether a box touches anything of the map. Over the grid's top is open
 * sky; off its sides or under its bottom is not known, so it counts as
 * blocked.
 */
export function boxBlocked(grid: Clearance, box: Box): boolean {
	const [nx, ny, nz] = grid.size;
	const [y0, yTop] = cells(grid, 1, box.min[1], box.max[1]);
	if (y0 >= ny) {
		return false;
	}
	const [x0, x1] = cells(grid, 0, box.min[0], box.max[0]);
	const [z0, z1] = cells(grid, 2, box.min[2], box.max[2]);
	if (x0 < 0 || z0 < 0 || y0 < 0 || x1 >= nx || z1 >= nz) {
		return true;
	}
	const y1 = Math.min(ny - 1, yTop);
	for (let x = x0; x <= x1; x += 1) {
		for (let z = z0; z <= z1; z += 1) {
			const column = x * nz + z;
			if ((grid.tops[column] as number) < y0) {
				continue;
			}
			for (let y = y0; y <= y1; y += 1) {
				const bit = column * ny + y;
				if (cellFilled(grid.bits, bit)) {
					return true;
				}
			}
		}
	}
	return false;
}

/** The drawn top of a column in map space; the grid's floor when empty. */
function columnTop(grid: Clearance, column: number): number {
	const top = grid.tops[column] as number;
	if (top < 0) {
		return grid.origin[1];
	}
	const part = (grid.heights[column] as number) / 255;
	return grid.origin[1] + (top + part) * grid.cell;
}

/**
 * The top of the highest thing of the map under a box's footprint (its x
 * and z), and the lowest of its columns' tops: the ground a tower stands
 * on there, and how even it is. Null when the footprint leaves the grid.
 */
export function groundUnder(
	grid: Clearance,
	box: Box
): { high: number; low: number } | null {
	const [nx, , nz] = grid.size;
	const [x0, x1] = cells(grid, 0, box.min[0], box.max[0]);
	const [z0, z1] = cells(grid, 2, box.min[2], box.max[2]);
	if (x0 < 0 || z0 < 0 || x1 >= nx || z1 >= nz) {
		return null;
	}
	let high = Number.NEGATIVE_INFINITY;
	let low = Number.POSITIVE_INFINITY;
	for (let x = x0; x <= x1; x += 1) {
		for (let z = z0; z <= z1; z += 1) {
			const top = columnTop(grid, x * nz + z);
			high = Math.max(high, top);
			low = Math.min(low, top);
		}
	}
	return { high, low };
}

/**
 * Where a box dropped straight down from where it is first rests on the
 * map: the top of the highest thing under its footprint and not above its
 * bottom. The grid's floor when nothing is there, and when the footprint
 * leaves the grid (not known, so the drop stops at the grid's floor).
 */
export function restingY(grid: Clearance, box: Box): number {
	const [nx, ny, nz] = grid.size;
	const [x0, x1] = cells(grid, 0, box.min[0], box.max[0]);
	const [z0, z1] = cells(grid, 2, box.min[2], box.max[2]);
	if (x0 < 0 || z0 < 0 || x1 >= nx || z1 >= nz) {
		return grid.origin[1];
	}
	const from = Math.min(
		ny - 1,
		Math.floor((box.min[1] + SKIN - grid.origin[1]) / grid.cell)
	);
	let [, rest] = grid.origin;
	for (let x = x0; x <= x1; x += 1) {
		for (let z = z0; z <= z1; z += 1) {
			const column = x * nz + z;
			for (let y = from; y >= 0; y -= 1) {
				const bit = column * ny + y;
				if (cellFilled(grid.bits, bit)) {
					const top =
						y === grid.tops[column]
							? columnTop(grid, column)
							: grid.origin[1] + (y + 1) * grid.cell;
					rest = Math.max(rest, Math.min(top, box.min[1]));
					break;
				}
			}
		}
	}
	return rest;
}

/** Whether the map is anywhere on the straight way between two points. */
export function wayBlocked(grid: Clearance, from: Vec3, to: Vec3): boolean {
	return wayHit(grid, from, to) !== null;
}

/** How far along the straight way from one point to another (0 to 1) the
 * map is first met, or null when the way is clear. */
export function wayHit(grid: Clearance, from: Vec3, to: Vec3): number | null {
	const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
	const steps = Math.max(1, Math.ceil(length / (grid.cell * 0.5)));
	const [nx, ny, nz] = grid.size;
	for (let i = 0; i <= steps; i += 1) {
		const k = i / steps;
		const x = Math.floor(
			(from[0] + (to[0] - from[0]) * k - grid.origin[0]) / grid.cell
		);
		const y = Math.floor(
			(from[1] + (to[1] - from[1]) * k - grid.origin[1]) / grid.cell
		);
		const z = Math.floor(
			(from[2] + (to[2] - from[2]) * k - grid.origin[2]) / grid.cell
		);
		if (y >= ny || x < 0 || z < 0 || y < 0 || x >= nx || z >= nz) {
			continue;
		}
		const bit = (x * nz + z) * ny + y;
		if (cellFilled(grid.bits, bit)) {
			return k;
		}
	}
	return null;
}
