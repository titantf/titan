// Heatmap maths for "The field": world units -> overview picture -> grid
// cells per team. Pure and zod-free; the server bins, the browser only paints.
import type { MapHeatPoint } from "@hype/contracts/maps";

/** Where the overview picture sits in the world (see `MapOverview`). */
export interface Placement {
	/** Picture size in pixels. */
	height: number;
	/** World units of the picture's top-left corner. */
	posX: number;
	posY: number;
	/** The overview was made with the map turned 90 degrees. */
	rotate: boolean;
	/** World units per picture pixel. */
	scale: number;
	width: number;
}

/** A point on the picture, 0 to 1 from the top-left corner. */
export interface PicturePoint {
	u: number;
	v: number;
}

/**
 * World (x, y) to a spot on the overview picture, as Source's own overview
 * does it: x grows to the right, world y grows up while picture y grows
 * down. `rotate` turns the result a quarter turn (unverified against a real
 * rotated overview; Titan's capture rig makes unrotated ones). Points off the
 * picture, and any input when the placement is unusable, give null.
 */
export function worldToPicture(
	x: number,
	y: number,
	p: Placement
): PicturePoint | null {
	if (!(p.scale > 0 && p.width > 0 && p.height > 0)) {
		return null;
	}
	const u = (x - p.posX) / p.scale / p.width;
	const v = (p.posY - y) / p.scale / p.height;
	const point = p.rotate ? { u: v, v: 1 - u } : { u, v };
	if (
		!(Number.isFinite(point.u) && Number.isFinite(point.v)) ||
		point.u < 0 ||
		point.u > 1 ||
		point.v < 0 ||
		point.v > 1
	) {
		return null;
	}
	return point;
}

/** One grid cell with events in it; `n` is the event count. */
export interface HeatCell {
	col: number;
	n: number;
	row: number;
}

/**
 * Counts picture points into a `size` x `size` grid. Only cells with events
 * come back, in row then column order, so the output is stable.
 */
export function binPoints(
	points: readonly PicturePoint[],
	size: number
): HeatCell[] {
	const counts = new Map<number, number>();
	for (const { u, v } of points) {
		const col = Math.min(size - 1, Math.floor(u * size));
		const row = Math.min(size - 1, Math.floor(v * size));
		const key = row * size + col;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([key, n]) => ({ col: key % size, n, row: Math.floor(key / size) }));
}

/**
 * How strongly a cell is painted, 0.18 to 1. The square root keeps one busy
 * choke point from washing every other spot out.
 */
export function cellStrength(n: number, max: number): number {
	if (!(n > 0 && max > 0)) {
		return 0;
	}
	return 0.18 + 0.82 * Math.sqrt(Math.min(1, n / max));
}

export const HEAT_KINDS = ["kills", "deaths", "captures"] as const;
export type HeatKind = (typeof HEAT_KINDS)[number];
export type Team = "red" | "blu";

export interface HeatLayer {
	blu: HeatCell[];
	/** Events of each team that landed on the picture. */
	count: Record<Team, number>;
	/** Highest cell count over both teams, so RED and BLU compare. */
	max: number;
	red: HeatCell[];
}

export interface HeatLayers {
	layers: Record<HeatKind, HeatLayer>;
	/** Events the server sampled the points from. */
	sampleOf: number;
	size: number;
}

const teamOf = (index: MapHeatPoint[2]): Team => (index === 2 ? "red" : "blu");

function layerOf(
	points: readonly MapHeatPoint[],
	p: Placement,
	size: number
): HeatLayer {
	const byTeam: Record<Team, PicturePoint[]> = { blu: [], red: [] };
	for (const [x, y, team] of points) {
		const at = worldToPicture(x, y, p);
		if (at) {
			byTeam[teamOf(team)].push(at);
		}
	}
	const red = binPoints(byTeam.red, size);
	const blu = binPoints(byTeam.blu, size);
	const max = Math.max(0, ...red.map((c) => c.n), ...blu.map((c) => c.n));
	return {
		blu,
		count: { blu: byTeam.blu.length, red: byTeam.red.length },
		max,
		red,
	};
}

/** All three layers, binned on the server so the browser gets cells, not points. */
export function buildHeatLayers(
	heat: Record<HeatKind, readonly MapHeatPoint[]> & { sampleOf: number },
	p: Placement,
	size = 64
): HeatLayers {
	return {
		layers: {
			captures: layerOf(heat.captures, p, size),
			deaths: layerOf(heat.deaths, p, size),
			kills: layerOf(heat.kills, p, size),
		},
		sampleOf: heat.sampleOf,
		size,
	};
}

/** True when a layer has nothing to paint. */
export function layerIsEmpty(layer: HeatLayer): boolean {
	return layer.count.red + layer.count.blu === 0;
}
