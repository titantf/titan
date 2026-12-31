import type { ServerView } from "./types";

export const formatCredits = (cents: number): string =>
	`$${(cents / 100).toLocaleString("en-US", {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	})}`;

export const formatNumber = (value: number): string =>
	value.toLocaleString("en-US");

/** Toolbar badge text for an unread count ("" hides the badge). */
export function badgeText(unread: number | null | undefined): string {
	if (!unread || unread <= 0) {
		return "";
	}
	return unread > 99 ? "99+" : String(unread);
}

/**
 * The second line of a server row. Servers share their names ("MvM x1000"
 * runs in Germany and in Malaysia), so the region and the map tell them apart.
 */
export function serverLine({ region, state }: ServerView): string {
	return [region, state?.mapName || state?.map, state?.locked ? "Password" : ""]
		.filter(Boolean)
		.join(" · ");
}

/** Seats taken; "" while a server that changes maps reports no seats. */
export const seatsText = ({ state }: ServerView): string =>
	state && state.slots > 0 ? `${state.players}/${state.slots}` : "";
