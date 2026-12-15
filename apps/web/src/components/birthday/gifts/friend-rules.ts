/**
 * What the friend-facing gift links say and show (bun-tested, React-free).
 * Kept apart from gift-rules.ts (the send form's checks) so the home band,
 * the follows list and the profile banner pull in only these few lines.
 */

/** "Last day to send a gift", "3 days left to send a gift". */
export function daysLeftText(daysLeft: number): string {
	if (daysLeft <= 0) {
		return "Last day to send a gift";
	}
	return `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left to send a gift`;
}

/**
 * The home band's gift links: friends whose birthday is today and who can
 * still get a gift from the viewer, the first `shown` by name and how many
 * more (the band links those to the send page's friend list).
 */
export function bandGiftFriends<
	T extends { birthdayToday: boolean; canSend: boolean },
>(friends: readonly T[], shown: number): { more: number; shown: T[] } {
	const today = friends.filter((f) => f.birthdayToday && f.canSend);
	return {
		more: Math.max(0, today.length - shown),
		shown: today.slice(0, shown),
	};
}

/**
 * The friend the send flow shows its steps for, or null when the viewer
 * cannot send to `to` now. The review keeps the friend it opened with until
 * it is left: sending refreshes the friends list (the send's own live hint
 * can land before the answer), and a list that already says "sent" must not
 * swap the review for "already on its way" and lose the confirmation.
 */
export function sendTarget<T extends { canSend: boolean; steamId: string }>(
	friends: readonly T[],
	to: string,
	reviewing: T | null
): T | null {
	if (reviewing && reviewing.steamId === to) {
		return reviewing;
	}
	const friend = friends.find((f) => f.steamId === to);
	return friend?.canSend ? friend : null;
}
