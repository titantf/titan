// Deterministic random numbers for the game harnesses (game-sim.ts and
// soak/game-soak.ts): the same --seed replays the same traffic.

/** Park-Miller minimal standard generator: a float in [0, 1) per call. */
export function parkMiller(seed: number) {
	const m = 2_147_483_647;
	let state = (Math.abs(Math.floor(seed)) % (m - 1)) + 1;
	return () => {
		state = (state * 48_271) % m;
		return (state - 1) / (m - 1);
	};
}

/** `rand()` in [0, 1) and `int(min, max)` inclusive, both from one seeded stream. */
export function seededRng(seed: number) {
	const rand = parkMiller(seed);
	const int = (min: number, max: number) =>
		min + Math.floor(rand() * (max - min + 1));
	return { int, rand };
}
