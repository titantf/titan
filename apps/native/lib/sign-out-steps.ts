// The order of a sign-out, with every device side effect injected.
// Platform-free (bun-tested); `lib/sign-out.ts` wires the real modules.

/**
 * What the sign-out question says. `waiting`: actions the app promised to
 * send once the connection is back; signing out drops them.
 */
export function signOutMessage(waiting: number): string {
	const push = "This phone stops getting push notifications.";
	if (waiting === 0) {
		return push;
	}
	const what =
		waiting === 1
			? "1 saved action has not been sent yet and will be lost."
			: `${waiting} saved actions have not been sent yet and will be lost.`;
	return `${push} ${what}`;
}

export interface SignOutSteps {
	/** Forget the cache (queries + paused mutations). */
	clearCache: () => Promise<void>;
	/** Remove delivered notifications, scheduled reminders and push state. */
	clearDeviceNotifications: () => Promise<void>;
	/** DELETE this device's token while the session still authorizes it. */
	deleteRemoteToken: () => Promise<"deleted" | "none">;
	/** OS-level fallback: stop delivering pushes to this install at all. */
	disableOsPush: () => Promise<void>;
	/** End the session locally and with the API (later, when it is out of reach). */
	endSession: () => Promise<void>;
}

/**
 * Sign out without leaving the old account behind on the device:
 * 1. DELETE the push token; if that fails (offline, timeout), unregister the
 *    install from push at the OS level so no further push for this account
 *    is shown (the next sign-in registers again);
 * 2. clear delivered notifications and local event reminders;
 * 3. end the session (the server also stops pushing to tokens of ended
 *    sessions), then clear the cache — even if ending the session failed.
 */
export async function runSignOut(steps: SignOutSteps): Promise<void> {
	let removed = false;
	try {
		await steps.deleteRemoteToken();
		removed = true;
	} catch {
		removed = false;
	}
	if (!removed) {
		await steps.disableOsPush().catch(() => undefined);
	}
	await steps.clearDeviceNotifications().catch(() => undefined);
	try {
		await steps.endSession();
	} finally {
		await steps.clearCache();
	}
}
