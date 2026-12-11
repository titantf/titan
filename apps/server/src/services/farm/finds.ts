// Found seeds from play time on the titan servers. The game API's playtime
// counter hands over the clamped, non-AFK seconds of each flush (inside the
// counters transaction); every `playRollSeconds` of them is one roll, and at
// most `playFindsPerDay` seeds are found per UTC day. Time played after the
// day's last find is not banked.
import type { FarmCropId } from "@hype/contracts/farm-catalog";
import { FARM_RULES, farmDay } from "@hype/contracts/farm-catalog";

import type { FarmCtx } from "./context";
import type { ObjectId } from "./plot";
import { loadPlot, savePlot } from "./plot";
import { rollPlayFind } from "./rolls";

export async function addPlaySeconds(
	ctx: FarmCtx,
	userId: ObjectId,
	seconds: number
): Promise<FarmCropId[]> {
	if (!(Number.isFinite(seconds) && seconds > 0)) {
		return [];
	}
	const plot = await loadPlot(userId, ctx.session, ctx.now);
	const today = farmDay(ctx.now);
	let count = plot.findDay === today ? plot.findCount : 0;
	if (count >= FARM_RULES.playFindsPerDay) {
		if (plot.playSeconds !== 0) {
			await savePlot(plot, { $set: { playSeconds: 0 } }, ctx.session);
		}
		return [];
	}
	let banked = plot.playSeconds + Math.floor(seconds);
	const found: FarmCropId[] = [];
	while (
		banked >= FARM_RULES.playRollSeconds &&
		count < FARM_RULES.playFindsPerDay
	) {
		banked -= FARM_RULES.playRollSeconds;
		const seed = rollPlayFind(ctx.rng);
		if (seed) {
			found.push(seed);
			count += 1;
		}
	}
	if (count >= FARM_RULES.playFindsPerDay) {
		banked = 0;
	}
	const inc: Record<string, number> = {};
	for (const seed of found) {
		inc[`seeds.${seed}`] = (inc[`seeds.${seed}`] ?? 0) + 1;
	}
	await savePlot(
		plot,
		{
			$inc: inc,
			$set: { findCount: count, findDay: today, playSeconds: banked },
		},
		ctx.session
	);
	return found;
}
