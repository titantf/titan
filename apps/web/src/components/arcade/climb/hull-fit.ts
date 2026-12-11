/**
 * How much the climber is drawn: his model, measured with everything he
 * wears on (a tall hat included) across every clip the Climb plays, is
 * scaled down until it is inside the hull of layout.ts, and never drawn
 * larger than the game's own size.
 */

import { HULL } from "./layout";

/** How far a drawn model reaches from his feet, in metres. */
export interface Reach {
	height: number;
	radius: number;
}

/** The scale that holds a model of this reach inside the hull. */
export function hullFit(reach: Reach): number {
	return Math.min(
		1,
		reach.radius > 0 ? HULL.radius / reach.radius : 1,
		reach.height > 0 ? HULL.height / reach.height : 1
	);
}
