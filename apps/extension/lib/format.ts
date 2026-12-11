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
