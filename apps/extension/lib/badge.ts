import { ensureUnreadAlarm } from "./alarm";
import { fetchUnread } from "./api";
import { badgeText } from "./format";

const action = () => browser.action ?? browser.browserAction;

/** Show the unread notification count on the toolbar icon. */
export async function setBadge(unread: number | null): Promise<void> {
	const text = badgeText(unread);
	await action().setBadgeText({ text });
	if (text) {
		await action().setBadgeBackgroundColor({ color: "#000000" });
	}
}

export async function refreshBadge(): Promise<void> {
	let unread: number | null;
	try {
		unread = await fetchUnread();
	} catch {
		// Site unreachable: keep the last value and schedule.
		return;
	}
	await setBadge(unread).catch(() => undefined);
	// Signed out (401): poll every 15 min instead of every minute.
	await ensureUnreadAlarm(browser.alarms, unread !== null).catch(
		() => undefined
	);
}
