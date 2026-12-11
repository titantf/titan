// What the auction clock says. Pure text from milliseconds left, so the
// server render and the browser print the same thing for the same `now`.

const two = (n: number) => String(n).padStart(2, "0");

/** Whole seconds left, rounded up, so the clock shows 0:01 until the end. */
const secondsLeft = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

/**
 * The big clock: "2d 04h" above a day, "4:12:33" above an hour, then "12:05".
 * Ended auctions read "0:00".
 */
export function clockText(msLeft: number): string {
	const total = secondsLeft(msLeft);
	const days = Math.floor(total / 86_400);
	const hours = Math.floor((total % 86_400) / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = total % 60;
	if (days > 0) {
		return `${days}d ${two(hours)}h`;
	}
	if (hours > 0) {
		return `${hours}:${two(minutes)}:${two(seconds)}`;
	}
	return `${minutes}:${two(seconds)}`;
}

/** Short time left for a card or a row: "2d 4h", "4h 12m", "12m 05s", "42s". */
export function timeLeftText(msLeft: number): string {
	const total = secondsLeft(msLeft);
	if (total === 0) {
		return "Ended";
	}
	const days = Math.floor(total / 86_400);
	const hours = Math.floor((total % 86_400) / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = total % 60;
	if (days > 0) {
		return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
	}
	if (hours > 0) {
		return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
	}
	return minutes > 0 ? `${minutes}m ${two(seconds)}s` : `${seconds}s`;
}

const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The same in words, for screen readers: "4 hours 12 minutes left". */
export function timeLeftWords(msLeft: number): string {
	const total = secondsLeft(msLeft);
	if (total === 0) {
		return "Ended";
	}
	const days = Math.floor(total / 86_400);
	const hours = Math.floor((total % 86_400) / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	let parts: string[];
	if (days > 0) {
		parts = [unit(days, "day"), hours > 0 ? unit(hours, "hour") : ""];
	} else if (hours > 0) {
		parts = [unit(hours, "hour"), minutes > 0 ? unit(minutes, "minute") : ""];
	} else if (minutes > 0) {
		parts = [unit(minutes, "minute")];
	} else {
		parts = [unit(total, "second")];
	}
	return `${parts.filter(Boolean).join(" ")} left`;
}
