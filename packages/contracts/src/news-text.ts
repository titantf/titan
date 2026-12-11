// Wording shared by the server's audit lines and the admin page: schedule
// labels, "same feed address" and what an edit changed. No imports, so
// client components can use it without zod (see zod-free.test.ts).

/** The fields of a feed that staff edit (the shape of `FeedDraft`). */
export interface FeedSettings {
	dailyCap: number;
	intervalMinutes: number;
	name: string;
	picture: string | null;
	url: string;
}

/** "Every 15 minutes", "Every hour", "Every 3 hours". */
export function intervalLabel(minutes: number): string {
	if (minutes < 60) {
		return `Every ${minutes} minutes`;
	}
	const hours = minutes / 60;
	return hours === 1 ? "Every hour" : `Every ${hours} hours`;
}

const TRAILING_SLASH = /\/+$/u;

/** One spelling of a feed address: host case and a trailing slash do not count. */
export function feedUrlKey(url: string): string {
	try {
		const u = new URL(url.trim());
		return `${u.host.toLowerCase()}${u.pathname.replace(TRAILING_SLASH, "")}${u.search}`;
	} catch {
		return url.trim();
	}
}

/** Two addresses that mean the same feed. */
export const sameFeedUrl = (a: string, b: string): boolean =>
	feedUrlKey(a) === feedUrlKey(b);

/**
 * What an edit changed, as the audit log line: "Daily cap 6 to 3. Every 30
 * minutes to every hour." Empty when nothing changed.
 */
export function describeFeedChanges(
	before: FeedSettings,
	after: FeedSettings
): string {
	const parts: string[] = [];
	if (before.name.trim() !== after.name.trim()) {
		parts.push(`Name "${before.name.trim()}" to "${after.name.trim()}".`);
	}
	if (!sameFeedUrl(before.url, after.url)) {
		parts.push(`Address ${before.url.trim()} to ${after.url.trim()}.`);
	}
	if (before.picture !== after.picture) {
		parts.push(after.picture ? "New picture." : "Picture removed.");
	}
	if (before.intervalMinutes !== after.intervalMinutes) {
		parts.push(
			`${intervalLabel(before.intervalMinutes)} to ${intervalLabel(after.intervalMinutes).toLowerCase()}.`
		);
	}
	if (before.dailyCap !== after.dailyCap) {
		parts.push(`Daily cap ${before.dailyCap} to ${after.dailyCap}.`);
	}
	return parts.join(" ");
}
