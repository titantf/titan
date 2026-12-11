import type { AlarmsApi } from "./alarm";
import { ensureUnreadAlarm, UNREAD_ALARM } from "./alarm";

/** Name of the alarm that polls the unread notification count. */
export const BADGE_ALARM = UNREAD_ALARM;

/** Runtime message the popup sends after a signed-in load (popup/app.tsx). */
export const REFRESH_BADGE_MESSAGE = "refresh-badge";

interface Listener<T extends unknown[]> {
	addListener: (fn: (...args: T) => void) => void;
}

/** The subset of the WebExtension API the background script uses. */
export interface BackgroundApi {
	alarms: AlarmsApi & {
		onAlarm: Listener<[{ name: string }]>;
	};
	runtime: {
		onInstalled: Listener<[]>;
		onMessage: Listener<[unknown]>;
		onStartup: Listener<[]>;
	};
}

/**
 * Keep the toolbar badge current: refresh on the unread alarm, on browser
 * start / install and when the popup asks after a signed-in load (so polling
 * resumes at once after a sign-in). Listeners are registered synchronously
 * on every worker start; the alarm itself is created only when missing
 * (lib/alarm.ts), because re-creating it on each MV3 worker wake would move
 * its next fire.
 */
export function registerBadgeRefresh(
	api: BackgroundApi,
	refresh: () => void
): Promise<void> {
	api.alarms.onAlarm.addListener((alarm) => {
		if (alarm.name === BADGE_ALARM) {
			refresh();
		}
	});
	api.runtime.onStartup.addListener(() => refresh());
	api.runtime.onInstalled.addListener(() => refresh());
	api.runtime.onMessage.addListener((message) => {
		if (message === REFRESH_BADGE_MESSAGE) {
			refresh();
		}
	});
	return ensureUnreadAlarm(api.alarms, null).catch(() => undefined);
}
