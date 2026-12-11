// The TF2 props the Climb puts in its tower, by model path under models/
// (the stage's itemModelUrl). One list for the world and the asset tests.

/** The crates a floor is built of. */
export const CLIMB_CRATES = [
	"props_2fort/miningcrate001",
	"props_2fort/miningcrate002",
] as const;

/** What a floor can hold. */
export const CLIMB_PICKUPS = {
	coin: "items/currencypack_small",
	medkit: "items/medkit_small",
	point: "props_gameplay/cap_point_base",
} as const;

/** Every prop model the Climb loads. */
export const CLIMB_MODELS: readonly string[] = [
	...CLIMB_CRATES,
	...Object.values(CLIMB_PICKUPS),
];
