/**
 * Short times of the chat channel list, as messaging apps show them:
 * "now", "5m", "3h", "Yesterday", "Sun", "Nov 9", "Nov 9, 2025".
 * Pure (the clock is a parameter) so it is testable and renders the same
 * on every call within one tick.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const startOfDay = (d: Date) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function chatTime(date: string | number | Date, now: Date): string {
	const at = new Date(date);
	const ms = at.getTime();
	if (Number.isNaN(ms)) {
		return "";
	}
	const ago = now.getTime() - ms;
	if (ago < MINUTE) {
		return "now";
	}
	if (ago < HOUR) {
		return `${Math.floor(ago / MINUTE)}m`;
	}
	if (ago < DAY) {
		return `${Math.floor(ago / HOUR)}h`;
	}
	const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
	if (days === 1) {
		return "Yesterday";
	}
	if (days < 7) {
		return at.toLocaleDateString("en-US", { weekday: "short" });
	}
	return at.toLocaleDateString("en-US", {
		day: "numeric",
		month: "short",
		...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
	});
}
