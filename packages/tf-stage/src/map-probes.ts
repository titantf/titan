// TF2's light for what has no lightmap, as tools/tf-assets (map_probes.py)
// writes it: the map's leaf ambient samples, each an ambient cube (six
// colours, one per axis direction) with the map's spot and point lights
// folded in and whether the sun reaches it, plus the map's sun. All in the
// map's GLB space. map-light.ts lights props with it and the stage's "map"
// mood lights mercs with it. No three.js here.

/** A Vec3 as a tuple. */
export type Vec3 = readonly [number, number, number];

export interface MapProbes {
	/** The probes in each lookup cell, by cellKey. */
	readonly cells: ReadonlyMap<number, readonly number[]>;
	readonly count: number;
	/** 18 per probe: r, g, b of +x, -x, +y, -y, +z, -z, linear. */
	readonly cubes: Float32Array;
	/** 3 per probe. */
	readonly points: Float32Array;
	readonly sun: { direction: Vec3; intensity: Vec3 };
	/** 1 where the sun reaches the probe, 0 where it does not. */
	readonly sunlit: Float32Array;
}

/** The light at a point: an ambient cube and how much the sun reaches. */
export interface ProbeLight {
	cube: number[];
	sunlit: number;
}

const MAGIC = "TFLP";
const VERSION = 1;
const HEAD_BYTES = 36;
const PROBE_BYTES = 40;
/** The lookup grid's cell, in metres. */
const CELL = 2;
/** How many probes a point blends. */
const NEAREST = 4;
/** How many rings of cells a lookup searches before giving up. */
const RINGS = 8;

/** Cells a side the lookup grid's key covers (2^17 cells of CELL metres,
 * centred on the origin): far past any TF2 map. */
const KEY_SIDE = 2 ** 17;
const KEY_MID = 2 ** 16;

/** One number per cell (exact in a double), so a lookup builds no string. */
function cellKey(x: number, y: number, z: number): number {
	return ((x + KEY_MID) * KEY_SIDE + (y + KEY_MID)) * KEY_SIDE + (z + KEY_MID);
}

/** Reads map_probes.py's JSON file ({format, version, data: base64});
 * throws when it is not one. */
export function probesFromJson(raw: unknown): MapProbes {
	const file = raw as { data?: unknown; format?: unknown } | null;
	if (file?.format !== "tf-probes" || typeof file.data !== "string") {
		throw new Error("Not a light probe file this stage reads");
	}
	const text = atob(file.data);
	const bytes = new Uint8Array(text.length);
	for (let n = 0; n < text.length; n += 1) {
		bytes[n] = text.charCodeAt(n);
	}
	return readProbes(bytes.buffer);
}

/** Reads the probes' binary layout; throws when it is not one. */
export function readProbes(buffer: ArrayBuffer): MapProbes {
	const view = new DataView(buffer);
	const magic = String.fromCharCode(
		...new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength))
	);
	if (magic !== MAGIC || view.getUint32(4, true) !== VERSION) {
		throw new Error("Not a light probe file this stage reads");
	}
	const count = view.getUint32(8, true);
	if (buffer.byteLength < HEAD_BYTES + count * PROBE_BYTES) {
		throw new Error("The light probe file is cut short");
	}
	const float = (at: number) => view.getFloat32(at, true);
	const sun = {
		direction: [float(24), float(28), float(32)] as const,
		intensity: [float(12), float(16), float(20)] as const,
	};
	const points = new Float32Array(count * 3);
	const cubes = new Float32Array(count * 18);
	const sunlit = new Float32Array(count);
	const cells = new Map<number, number[]>();
	for (let n = 0; n < count; n += 1) {
		const at = HEAD_BYTES + n * PROBE_BYTES;
		for (let k = 0; k < 3; k += 1) {
			points[n * 3 + k] = float(at + 4 * k);
		}
		for (let face = 0; face < 6; face += 1) {
			const colour = at + 12 + face * 4;
			const step = 2 ** view.getInt8(colour + 3);
			for (let k = 0; k < 3; k += 1) {
				cubes[n * 18 + face * 3 + k] = view.getUint8(colour + k) * step;
			}
		}
		sunlit[n] = view.getUint8(at + 36) / 255;
		const key = cellKey(
			Math.floor((points[n * 3] ?? 0) / CELL),
			Math.floor((points[n * 3 + 1] ?? 0) / CELL),
			Math.floor((points[n * 3 + 2] ?? 0) / CELL)
		);
		const list = cells.get(key);
		if (list) {
			list.push(n);
		} else {
			cells.set(key, [n]);
		}
	}
	return { cells, count, cubes, points, sun, sunlit };
}

/** The probes a lookup from each cell weighs, by cellKey, per probe set:
 * which probes the ring search gathers depends only on the cell. */
const searched = new WeakMap<MapProbes, Map<number, number[]>>();

/** The probes round a cell: ring by ring (each ring the shell of cells
 * one further out), stopping after the first ring that brings the count
 * to NEAREST. */
function candidates(
	probes: MapProbes,
	cx: number,
	cy: number,
	cz: number
): number[] {
	let known = searched.get(probes);
	if (!known) {
		known = new Map();
		searched.set(probes, known);
	}
	const key = cellKey(cx, cy, cz);
	const cached = known.get(key);
	if (cached) {
		return cached;
	}
	const found: number[] = [...(probes.cells.get(key) ?? [])];
	// Ring 1 always: a nearer probe can sit in the next cell.
	for (
		let ring = 1;
		ring <= RINGS && (ring === 1 || found.length < NEAREST);
		ring += 1
	) {
		gatherRing(probes, [cx, cy, cz], ring, found);
	}
	known.set(key, found);
	return found;
}

/** Adds to found the probes of one ring: the shell of cells `ring` out
 * from the centre cell. */
function gatherRing(
	probes: MapProbes,
	[cx, cy, cz]: Vec3,
	ring: number,
	found: number[]
): void {
	for (let x = cx - ring; x <= cx + ring; x += 1) {
		const xEdge = x === cx - ring || x === cx + ring;
		for (let y = cy - ring; y <= cy + ring; y += 1) {
			const edge = xEdge || y === cy - ring || y === cy + ring;
			// Inside the shell only its two z faces are new.
			const step = edge ? 1 : 2 * ring;
			for (let z = cz - ring; z <= cz + ring; z += step) {
				const list = probes.cells.get(cellKey(x, y, z));
				if (list) {
					found.push(...list);
				}
			}
		}
	}
}

/** The NEAREST probes to a point among its cell's candidates, with their
 * squared distance. */
function nearest(probes: MapProbes, point: Vec3): [number, number][] {
	const near = candidates(
		probes,
		Math.floor(point[0] / CELL),
		Math.floor(point[1] / CELL),
		Math.floor(point[2] / CELL)
	);
	const found: [number, number][] = near.map((n) => {
		const dx = (probes.points[n * 3] ?? 0) - point[0];
		const dy = (probes.points[n * 3 + 1] ?? 0) - point[1];
		const dz = (probes.points[n * 3 + 2] ?? 0) - point[2];
		return [n, dx * dx + dy * dy + dz * dz];
	});
	return found.sort((a, b) => a[1] - b[1]).slice(0, NEAREST);
}

/** The light at a point of the map (GLB space): its nearest probes,
 * blended by inverse square distance. With no probe near, none. */
export function probeAt(probes: MapProbes, point: Vec3): ProbeLight | null {
	const near = nearest(probes, point);
	if (near.length === 0) {
		return null;
	}
	const cube: number[] = new Array(18).fill(0);
	let sunlit = 0;
	let total = 0;
	for (const [n, squared] of near) {
		const weight = 1 / (squared + 0.01);
		total += weight;
		sunlit += (probes.sunlit[n] ?? 0) * weight;
		for (let k = 0; k < 18; k += 1) {
			cube[k] = (cube[k] ?? 0) + (probes.cubes[n * 18 + k] ?? 0) * weight;
		}
	}
	return { cube: cube.map((value) => value / total), sunlit: sunlit / total };
}

/** The cube's light on a surface facing `normal` (unit, cube's axes), as
 * Source sums it: each axis' face weighted by the normal's square on it. */
export function cubeLight(cube: readonly number[], normal: Vec3): Vec3 {
	let [r, g, b] = [0, 0, 0];
	for (let axis = 0; axis < 3; axis += 1) {
		const n = normal[axis] ?? 0;
		const at = (n >= 0 ? axis * 2 : axis * 2 + 1) * 3;
		r += n * n * (cube[at] ?? 0);
		g += n * n * (cube[at + 1] ?? 0);
		b += n * n * (cube[at + 2] ?? 0);
	}
	return [r, g, b];
}

/** three's irradiance basis (shGetIrradianceAt): coefficient i lights a
 * normal by BASIS[i](n). */
const BASIS: readonly ((n: Vec3) => number)[] = [
	() => 0.886_227,
	([, y]) => 1.023_328 * y,
	([, , z]) => 1.023_328 * z,
	([x]) => 1.023_328 * x,
	([x, y]) => 0.858_086 * x * y,
	([, y, z]) => 0.858_086 * y * z,
	([, , z]) => 0.743_125 * z * z - 0.247_708,
	([x, , z]) => 0.858_086 * x * z,
	([x, y]) => 0.429_043 * (x * x - y * y),
];

/** Even directions over the sphere the fit samples. */
const DIRECTIONS: readonly Vec3[] = Array.from({ length: 256 }, (_, n) => {
	const y = 1 - (2 * (n + 0.5)) / 256;
	const ring = Math.sqrt(1 - y * y);
	const turn = n * Math.PI * (3 - Math.sqrt(5));
	return [Math.cos(turn) * ring, y, Math.sin(turn) * ring] as const;
});
const NORMS = BASIS.map((basis) =>
	DIRECTIONS.reduce((sum, direction) => sum + basis(direction) ** 2, 0)
);

/**
 * three's LightProbe coefficients (9 colours, flat r, g, b) that light a
 * surface like the cube does, times `scale`, for a map turned `yaw` about
 * the upright on the stage. three's diffuse divides irradiance by pi, so
 * the fit is of pi * scale * the cube's light.
 */
export function cubeToSh(
	cube: readonly number[],
	yaw: number,
	scale: number
): number[] {
	const cos = Math.cos(-yaw);
	const sin = Math.sin(-yaw);
	const out: number[] = new Array(27).fill(0);
	for (const direction of DIRECTIONS) {
		const [x, y, z] = direction;
		const light = cubeLight(cube, [x * cos + z * sin, y, -x * sin + z * cos]);
		for (let i = 0; i < BASIS.length; i += 1) {
			const weight = (BASIS[i] as (n: Vec3) => number)(direction);
			for (let k = 0; k < 3; k += 1) {
				out[i * 3 + k] = (out[i * 3 + k] ?? 0) + (light[k] ?? 0) * weight;
			}
		}
	}
	return out.map(
		(value, index) =>
			(value * Math.PI * scale) / (NORMS[Math.floor(index / 3)] ?? 1)
	);
}

/** What three's LightProbe gives a surface facing `normal` from these
 * coefficients, before its divide by pi (for tests and checks). */
export function shIrradiance(sh: readonly number[], normal: Vec3): Vec3 {
	let [r, g, b] = [0, 0, 0];
	BASIS.forEach((basis, i) => {
		const weight = basis(normal);
		r += (sh[i * 3] ?? 0) * weight;
		g += (sh[i * 3 + 1] ?? 0) * weight;
		b += (sh[i * 3 + 2] ?? 0) * weight;
	});
	return [r, g, b];
}
