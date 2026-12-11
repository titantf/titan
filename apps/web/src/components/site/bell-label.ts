/** Accessible name of the bell: the badge is visual only, so the count lives here. */
export function bellLabel(unread: number): string {
	if (unread <= 0) {
		return "Notifications";
	}
	return `Notifications, ${unread > 99 ? "99+" : unread} unread`;
}
