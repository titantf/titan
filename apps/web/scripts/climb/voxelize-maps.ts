#!/usr/bin/env bun
// Writes the Climb's clearance grids: for every map the tower stands in
// (engine.ts ZONES), which half-metre cells hold a drawn triangle of the
// converted map (tools/tf-assets maps.py). A cell is filled when a triangle
// touches it, so the grid never calls a cell free that has map in it.
//
//   bun apps/web/scripts/climb/voxelize-maps.ts <assets dir with maps/>
//
// Out: apps/web/public/arcade/climb/clearance/<map>.bin (gzip of the grid
// file clearance.ts reads). Run it again when a map is converted again.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { ZONES } from "@hype/contracts/climb-engine";
import type {
	Clearance,
	Vec3,
} from "../../src/components/arcade/climb/clearance";
import {
	cellFilled,
	fillCell,
	packClearance,
	parseClearance,
} from "../../src/components/arcade/climb/clearance";
import { topOverColumn } from "./column-top";
import type { Triangle } from "./glb-geometry";
import { eachTriangle, loadGeometry } from "./glb-geometry";
import { triangleTouchesBox } from "./triangle-box";

const CELL = 0.5;
/** How far round a zone's stand the grid reaches, in metres. */
const REACH = 112;
/** How far under the stand the grid reaches, in metres. */
const DEPTH = 16;
const OUT = join(import.meta.dirname, "../../public/arcade/climb/clearance");

interface MapEntry {
	file: string;
	id: string;
}

/** The part of the map round the stand that holds its drawn triangles. */
function regionOf(
	stand: Vec3,
	eachCorner: (visit: (x: number, y: number, z: number) => void) => void
): { max: Vec3; min: Vec3 } {
	const low = [stand[0] - REACH, stand[1] - DEPTH, stand[2] - REACH];
	const high = [stand[0] + REACH, Number.POSITIVE_INFINITY, stand[2] + REACH];
	const min = [
		Number.POSITIVE_INFINITY,
		low[1] as number,
		Number.POSITIVE_INFINITY,
	];
	const max = [
		Number.NEGATIVE_INFINITY,
		stand[1] + 1,
		Number.NEGATIVE_INFINITY,
	];
	eachCorner((x, y, z) => {
		if (
			x < (low[0] as number) ||
			x > (high[0] as number) ||
			z < (low[2] as number) ||
			z > (high[2] as number)
		) {
			return;
		}
		min[0] = Math.min(min[0] as number, x);
		min[2] = Math.min(min[2] as number, z);
		max[0] = Math.max(max[0] as number, x);
		max[1] = Math.max(max[1] as number, y);
		max[2] = Math.max(max[2] as number, z);
	});
	const snap = (value: number, way: 1 | -1) =>
		(way > 0 ? Math.ceil(value / CELL) + 1 : Math.floor(value / CELL) - 1) *
		CELL;
	return {
		max: [
			snap(max[0] as number, 1),
			snap(max[1] as number, 1),
			snap(max[2] as number, 1),
		],
		min: [
			snap(min[0] as number, -1),
			snap(min[1] as number, -1),
			snap(min[2] as number, -1),
		],
	};
}

interface Fill {
	bits: Uint8Array;
	highest: Float32Array;
	min: Vec3;
	size: readonly [number, number, number];
}

/** Cell range a triangle covers on one axis, clamped to the grid. */
function span(
	{ a, b, c }: Triangle,
	axis: 0 | 1 | 2,
	origin: number,
	cellsOnAxis: number
): readonly [number, number] {
	const values = [
		a.getComponent(axis),
		b.getComponent(axis),
		c.getComponent(axis),
	];
	return [
		Math.max(0, Math.floor((Math.min(...values) - origin) / CELL)),
		Math.min(
			cellsOnAxis - 1,
			Math.floor((Math.max(...values) - origin) / CELL)
		),
	] as const;
}

/** Fills the cells one triangle touches and raises the column tops it
 * covers. Returns how many cells were newly filled. */
function fillTriangle(
	triangle: Triangle,
	{ bits, highest, min, size }: Fill
): number {
	const { a, b, c } = triangle;
	const [nx, ny, nz] = size;
	const half = CELL / 2;
	const [x0, x1] = span(triangle, 0, min[0], nx);
	const [y0, y1] = span(triangle, 1, min[1], ny);
	const [z0, z1] = span(triangle, 2, min[2], nz);
	let filled = 0;
	for (let x = x0; x <= x1; x += 1) {
		for (let z = z0; z <= z1; z += 1) {
			const column = x * nz + z;
			const top = topOverColumn(
				a,
				b,
				c,
				[min[0] + x * CELL, min[2] + z * CELL],
				[min[0] + (x + 1) * CELL, min[2] + (z + 1) * CELL]
			);
			if (top !== null) {
				highest[column] = Math.max(highest[column] as number, top);
			}
			for (let y = y0; y <= y1; y += 1) {
				const bit = column * ny + y;
				const centre: Vec3 = [
					min[0] + (x + 0.5) * CELL,
					min[1] + (y + 0.5) * CELL,
					min[2] + (z + 0.5) * CELL,
				];
				if (
					!cellFilled(bits, bit) &&
					triangleTouchesBox(centre, half, a, b, c)
				) {
					fillCell(bits, bit);
					filled += 1;
				}
			}
		}
	}
	return filled;
}

async function voxelize(path: string, stand: Vec3) {
	const gltf = await loadGeometry(path);
	const region = regionOf(stand, (visit) => {
		eachTriangle(gltf.scene, ({ a, b, c }) => {
			visit(a.x, a.y, a.z);
			visit(b.x, b.y, b.z);
			visit(c.x, c.y, c.z);
		});
	});
	const size = [0, 1, 2].map((axis) =>
		Math.round(
			((region.max[axis] as number) - (region.min[axis] as number)) / CELL
		)
	) as [number, number, number];
	const [nx, ny, nz] = size;
	const bits = new Uint8Array(Math.ceil((nx * ny * nz) / 8));
	const highest = new Float32Array(nx * nz).fill(Number.NEGATIVE_INFINITY);
	let filled = 0;
	eachTriangle(gltf.scene, (triangle) => {
		filled += fillTriangle(triangle, { bits, highest, min: region.min, size });
	});
	const heights = new Uint8Array(nx * nz);
	const { tops } = parseClearance(
		packClearance({ bits, cell: CELL, heights, origin: region.min, size })
	);
	for (let column = 0; column < nx * nz; column += 1) {
		const top = tops[column] as number;
		if (top >= 0) {
			const floor = region.min[1] + top * CELL;
			const part = ((highest[column] as number) - floor) / CELL;
			// Sixteen steps (3 cm) are enough to stand a crate on and pack small.
			heights[column] = Math.ceil(Math.min(1, Math.max(0, part)) * 15) * 17;
		}
	}
	const grid: Pick<Clearance, "bits" | "cell" | "heights" | "origin" | "size"> =
		{ bits, cell: CELL, heights, origin: region.min, size };
	return { filled, grid };
}

const [assets] = process.argv.slice(2);
if (!assets) {
	throw new Error("Usage: voxelize-maps.ts <assets dir with maps/>");
}
const index = JSON.parse(
	await readFile(join(assets, "maps/index.json"), "utf8")
) as { maps: MapEntry[] };
await mkdir(OUT, { recursive: true });
for (const zone of ZONES) {
	const entry = index.maps.find((map) => map.id === zone.map);
	if (!entry) {
		throw new Error(`The assets have no map ${zone.map}`);
	}
	// biome-ignore lint/performance/noAwaitInLoops: one map at a time keeps only one map's triangles in memory
	const { filled, grid } = await voxelize(
		join(assets, "maps", entry.file),
		zone.stand.position
	);
	const packed = gzipSync(packClearance(grid), { level: 9 });
	await writeFile(join(OUT, `${zone.map}.bin`), packed);
	console.log(
		`${zone.map}: ${grid.size.join(" x ")} cells from ${grid.origin.join(", ")}, ${filled} filled, ${packed.length} bytes`
	);
}
