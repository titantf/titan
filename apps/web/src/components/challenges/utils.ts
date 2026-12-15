import { ApiError } from "@/lib/api-client";
import { safeDateFormat } from "@/lib/utc";

/** Legacy ItemImage() (shared resolver). */
export { itemImageUrl } from "@/lib/items";

/** Legacy SecondsToTime_Days: "1d 2h 3m 4s". */
export function formatDuration(totalSeconds: number): string {
	const s = Math.max(0, Math.floor(totalSeconds));
	const days = Math.floor(s / 86_400);
	const hours = Math.floor((s % 86_400) / 3600);
	const minutes = Math.floor((s % 3600) / 60);
	return `${days}d ${hours}h ${minutes}m ${s % 60}s`;
}

const dateTime = safeDateFormat(
	new Intl.DateTimeFormat("en-US", {
		dateStyle: "medium",
		timeStyle: "short",
	})
);

export const formatDateTime = (iso: string): string =>
	dateTime.format(new Date(iso));

export const errorMessage = (error: unknown): string =>
	error instanceof ApiError || error instanceof Error
		? error.message
		: "Something went wrong.";
