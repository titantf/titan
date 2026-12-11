// Lost-trail points of `plus.set` (legacy titan/plus/trail/lost.sp). The
// allow-listed particles and special effect indexes (LOST_TRAIL_PARTICLES,
// LOST_TRAIL_SPECIAL) are generated from the game's item schema into
// ./unusual-lists.ts by `bun run game:unusuals`.

/** The five particle points ("Apply To All" and the copy menu cover these, not `special`). */
export const LOST_TRAIL_PARTICLE_POINTS = [
	"lFoot",
	"rFoot",
	"lHand",
	"rHand",
	"back",
] as const;

/** Lost-trail attachment points (legacy columns lost_LFoot … lost_Special). */
export const LOST_TRAIL_POINTS = [
	...LOST_TRAIL_PARTICLE_POINTS,
	"special",
] as const;
export type LostTrailPoint = (typeof LOST_TRAIL_POINTS)[number];
