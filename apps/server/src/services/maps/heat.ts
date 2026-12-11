// Heatmap sample of a map: a reservoir of MAP_HEAT_POINTS_PER_MONTH slots
// per map and UTC month (Algorithm R). Every kill, death and capture is
// offered; the n-th event of the month replaces a random slot with
// probability cap / n, so the stored points stay a uniform sample of the
// month however busy the map is, and storage never grows past the cap.
import { MapHeatMonthModel, MapHeatPointModel } from "@hype/db";
import { MAP_HEAT_POINTS_PER_MONTH } from "@hype/game-contract";
import type { ClientSession } from "mongoose";

import { mapKey, monthKey, opts, recentMonths } from "./keys";

export interface HeatInput {
	kind: "kill" | "death" | "capture";
	team: number;
	x: number;
	y: number;
}

/** The slot event number `index` (0-based) of the month goes to, or null. */
export function reservoirSlot(
	index: number,
	cap: number,
	random: () => number = Math.random
): number | null {
	if (index < cap) {
		return index;
	}
	const j = Math.floor(random() * (index + 1));
	return j < cap ? j : null;
}

/** Offer events to this month's sample of the map. */
export async function offerHeat(
	map: string,
	at: Date,
	points: HeatInput[],
	session: ClientSession | null,
	cap = MAP_HEAT_POINTS_PER_MONTH
): Promise<void> {
	const usable = points.filter((p) => p.team === 2 || p.team === 3);
	if (usable.length === 0) {
		return;
	}
	const mapName = mapKey(map);
	const month = monthKey(at);
	const counter = await MapHeatMonthModel.findOneAndUpdate(
		{ mapName, month },
		{ $inc: { seen: usable.length } },
		{ ...opts(session), returnDocument: "after", upsert: true }
	).lean<{ seen: number }>();
	const first = (counter?.seen ?? usable.length) - usable.length;
	const ops = usable.flatMap((p, i) => {
		const slot = reservoirSlot(first + i, cap);
		if (slot === null) {
			return [];
		}
		return [
			{
				updateOne: {
					filter: { mapName, month, slot },
					update: { $set: { at, kind: p.kind, team: p.team, x: p.x, y: p.y } },
					upsert: true,
				},
			},
		];
	});
	if (ops.length > 0) {
		await MapHeatPointModel.bulkWrite(ops, { ...opts(session), ordered: true });
	}
}

export type HeatPoint = [number, number, 2 | 3];

/**
 * The heatmap of the map page: the sample of this and last month, at most
 * `cap` points (evenly thinned when both months are full). Null when there
 * is no point at all.
 */
export async function readHeat(
	map: string,
	now: Date,
	cap = MAP_HEAT_POINTS_PER_MONTH
): Promise<{
	captures: HeatPoint[];
	deaths: HeatPoint[];
	kills: HeatPoint[];
	sampleOf: number;
} | null> {
	const mapName = mapKey(map);
	const months = recentMonths(now);
	const [counters, rows] = await Promise.all([
		MapHeatMonthModel.find({ mapName, month: { $in: months } }).lean(),
		MapHeatPointModel.find(
			{ mapName, month: { $in: months } },
			{ _id: 0, kind: 1, team: 1, x: 1, y: 1 }
		)
			.sort({ month: -1, slot: 1 })
			.lean<{ kind: string; team: number; x: number; y: number }[]>(),
	]);
	if (rows.length === 0) {
		return null;
	}
	const step = rows.length > cap ? rows.length / cap : 1;
	const out = {
		captures: [] as HeatPoint[],
		deaths: [] as HeatPoint[],
		kills: [] as HeatPoint[],
	};
	for (let i = 0; i < rows.length && Math.floor(i / step) < cap; i += step) {
		const r = rows[Math.floor(i)];
		if (!r || (r.team !== 2 && r.team !== 3)) {
			continue;
		}
		const point: HeatPoint = [r.x, r.y, r.team];
		if (r.kind === "kill") {
			out.kills.push(point);
		} else if (r.kind === "death") {
			out.deaths.push(point);
		} else {
			out.captures.push(point);
		}
	}
	return {
		...out,
		sampleOf: counters.reduce((sum, c) => sum + (c.seen ?? 0), 0),
	};
}
