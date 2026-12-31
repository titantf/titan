// From beUI (https://beui.dev), MIT licence: ./LICENSE. Only the curves and
// springs the casino games use.

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
/** Accelerating, for things that fall (a dropped ball, a crashed plane). */
export const EASE_IN = [0.55, 0, 1, 0.45] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;

/** Press feedback on tappable surfaces. */
export const SPRING_PRESS = {
	damping: 30,
	mass: 0.6,
	stiffness: 500,
	type: "spring",
} as const;

/** Content swaps: two labels or icons trading places inside a control. */
export const SPRING_SWAP = {
	damping: 30,
	mass: 0.55,
	stiffness: 460,
	type: "spring",
} as const;

/** Things that glide from one place in the layout to another. */
export const SPRING_LAYOUT = {
	damping: 32,
	mass: 0.6,
	stiffness: 360,
	type: "spring",
} as const;

/** Follows the pointer (a card that tilts). */
export const SPRING_MOUSE = {
	damping: 15,
	mass: 0.3,
	stiffness: 200,
} as const;
