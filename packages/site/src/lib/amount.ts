// The numbers behind the amount control (components/core/amount-control):
// how many copies to buy, picked on the page and sent once (#1823).

const NOT_DIGITS = /\D/g;

/**
 * What a field for a whole number keeps of what is typed or pasted. The point
 * stays and what comes after it goes, so "1.50" is 1 and never 150.
 */
export function wholeAmount(text: string, maxDigits?: number): string {
	const [whole = "", decimals] = text.split(".", 2);
	const digits = whole.replace(NOT_DIGITS, "").slice(0, maxDigits);
	return decimals === undefined ? digits : `${digits}.`;
}

/** `n` as a whole number from `min` to `limit`. */
export function clampAmount(n: number, min: number, limit: number): number {
	const whole = Number.isFinite(n) ? Math.floor(n) : min;
	return Math.max(min, Math.min(Math.max(min, limit), whole));
}

/** How many of `price` each `balance` pays for, at most `limit`. */
export function mostAffordable(
	balance: number,
	price: number,
	limit: number
): number {
	if (price <= 0) {
		return limit;
	}
	return Math.max(0, Math.min(limit, Math.floor(balance / price)));
}

/** How far a held button moves on its `n`th repeat: faster the longer it is held. */
export function holdStep(n: number): number {
	if (n < 10) {
		return 1;
	}
	return n < 25 ? 5 : 10;
}

const HOLD_DELAY_MS = 400;
const HOLD_EVERY_MS = 80;

export interface Clock {
	clear: (id: unknown) => void;
	later: (run: () => void, ms: number) => unknown;
}

export const PAGE_CLOCK: Clock = {
	clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
	later: (run, ms) => setTimeout(run, ms),
};

export interface Hold {
	/** Let go. True when the hold moved the number, so its click counts no more. */
	stop: () => boolean;
}

/**
 * A button held down: after a moment it steps on its own, faster and faster,
 * until `step` answers false (the number is at its end) or it is let go.
 */
export function startHold(
	step: (size: number) => boolean,
	clock: Clock = PAGE_CLOCK
): Hold {
	let repeats = 0;
	let timer: unknown;
	const tick = () => {
		const more = step(holdStep(repeats));
		repeats += 1;
		timer = more ? clock.later(tick, HOLD_EVERY_MS) : undefined;
	};
	timer = clock.later(tick, HOLD_DELAY_MS);
	return {
		stop: () => {
			clock.clear(timer);
			return repeats > 0;
		},
	};
}
