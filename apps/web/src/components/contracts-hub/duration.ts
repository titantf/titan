// Time left and rough durations, as the hub writes them. Countdowns are cut
// down, never rounded up: "1 d 23 h" stays "1 d 23 h", it does not become
// "2 days". Estimates are coarse on purpose and always say "about".

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const YEAR = 365 * DAY;

const join = (a: number, unitA: string, b: number, unitB: string) =>
	b > 0 ? `${a} ${unitA} ${b} ${unitB}` : `${a} ${unitA}`;

/**
 * The two largest units of a time span, cut down: "9 y 300 d", "1 d 4 h",
 * "5 h 12 min", "42 min", "9 min 30 s", "45 s". Zero or less is "0 s".
 */
export function formatSpan(ms: number): string {
	const t = Math.max(0, Math.floor(ms / SECOND)) * SECOND;
	if (t >= YEAR) {
		return join(Math.floor(t / YEAR), "y", Math.floor((t % YEAR) / DAY), "d");
	}
	if (t >= DAY) {
		return join(Math.floor(t / DAY), "d", Math.floor((t % DAY) / HOUR), "h");
	}
	if (t >= HOUR) {
		return join(
			Math.floor(t / HOUR),
			"h",
			Math.floor((t % HOUR) / MINUTE),
			"min"
		);
	}
	if (t >= 10 * MINUTE) {
		return `${Math.floor(t / MINUTE)} min`;
	}
	if (t >= MINUTE) {
		return join(
			Math.floor(t / MINUTE),
			"min",
			Math.floor((t % MINUTE) / SECOND),
			"s"
		);
	}
	return `${t / SECOND} s`;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * A rough length for an estimate: "about 5 min" (never less), to 5 minutes
 * under an hour and a half, to the hour under a day and a half, then days,
 * months and years.
 */
export function formatAbout(seconds: number): string {
	const s = Math.max(0, seconds);
	if (s < 90 * 60) {
		return `about ${Math.max(5, Math.round(s / 300) * 5)} min`;
	}
	if (s < 36 * 3600) {
		return `about ${Math.round(s / 3600)} h`;
	}
	if (s < 60 * 86_400) {
		return `about ${plural(Math.round(s / 86_400), "day")}`;
	}
	if (s < 2 * 365 * 86_400) {
		return `about ${plural(Math.round(s / (30 * 86_400)), "month")}`;
	}
	return `about ${plural(Math.round(s / (365 * 86_400)), "year")}`;
}

/** How often a countdown has to redraw to stay true, in ms. */
export const tickFor = (msLeft: number): number =>
	msLeft < 10 * MINUTE ? SECOND : 10 * SECOND;

/** Share of a time limit still left, 0 to 1. A missing start counts as full. */
export function shareLeft(
	startMs: number | null,
	endMs: number,
	nowMs: number
): number {
	if (startMs === null || endMs <= startMs) {
		return nowMs < endMs ? 1 : 0;
	}
	return Math.min(1, Math.max(0, (endMs - nowMs) / (endMs - startMs)));
}
