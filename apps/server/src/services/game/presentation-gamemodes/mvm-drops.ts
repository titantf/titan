// The rolls that come with the bonus XP of an MvM mission, in one place: at the
// end of the mission (./mvm.ts), for a run that counts again
// (./mvm-valid-again.ts) and for a run that is rated later (./mvm-rate-again.ts).
import type { EventCtx } from "../core/registry";
import { dropMissionArt } from "../economy/art-drops";
import { dropMissionBlueprints } from "../economy/blueprint-drops";
import { dropEggs } from "../economy/egg-drops";

/**
 * A blueprint, a piece of art and a Pet Egg, each a roll of its own for each of
 * these players. `finishedAt` is the end of a run that is paid later: the game
 * can not say what it gave any more, so the website or the next join does.
 */
export async function dropWithBonus(
	ctx: EventCtx,
	steamIds: readonly string[],
	finishedAt: Date = ctx.occurredAt
) {
	const at = { ...ctx, occurredAt: finishedAt };
	const blueprints = await dropMissionBlueprints(at, steamIds);
	const art = await dropMissionArt(at, steamIds);
	// With the time of now: the eggs have a limit for each day.
	await dropEggs(ctx, "mission", [...steamIds]);
	return { art, blueprints };
}
