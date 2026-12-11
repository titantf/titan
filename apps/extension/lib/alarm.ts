// The unread-badge alarm. Alarms outlive the MV3 service worker, so the
// worker's start (every wake) must not re-create it: `alarms.create` with the
// same name replaces the alarm and moves its next fire, which multiplied the
// polling rate. Signed-out installs poll less often until a sign-in is seen.

export const UNREAD_ALARM = "unread-notifications";
/** Minutes between badge refreshes while signed in. */
export const SIGNED_IN_PERIOD = 1;
/** Minutes between refreshes after a 401 (the popup refreshes on sign-in). */
export const SIGNED_OUT_PERIOD = 15;

interface AlarmInfo {
	delayInMinutes?: number;
	periodInMinutes?: number;
}

/** The subset of `browser.alarms` used here (unit-testable). */
export interface AlarmsApi {
	create: (name: string, info: AlarmInfo) => unknown;
	get: (name: string) => Promise<{ periodInMinutes?: number } | undefined>;
}

/**
 * Makes sure the alarm exists with the period for `signedIn` (null: unknown,
 * keep any existing schedule). Only creates / replaces it when needed.
 */
export async function ensureUnreadAlarm(
	alarms: AlarmsApi,
	signedIn: boolean | null
): Promise<void> {
	const existing = await alarms.get(UNREAD_ALARM);
	if (existing && signedIn === null) {
		return;
	}
	const period = signedIn === false ? SIGNED_OUT_PERIOD : SIGNED_IN_PERIOD;
	if (existing?.periodInMinutes === period) {
		return;
	}
	await alarms.create(UNREAD_ALARM, {
		delayInMinutes: period,
		periodInMinutes: period,
	});
}
