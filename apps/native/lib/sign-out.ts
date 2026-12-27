import { authClient, owedSignOuts, sessionCookie } from "@/lib/auth-client";
import {
	clearDeviceNotifications,
	disableOsPush,
	unregisterPushToken,
} from "@/lib/push";
import { clearQueryCache } from "@/lib/query-client";
import { endSessionOrOwe } from "@/lib/sign-out-owed";
import { runSignOut } from "@/lib/sign-out-steps";

/** A later answer could sign out an account that signed in meanwhile. */
const END_SESSION_TIMEOUT_MS = 10_000;

/**
 * Sign out (see `runSignOut`): remove this device's push token while the
 * session still authorizes the DELETE (or stop OS delivery when it cannot),
 * clear the old account's notifications and reminders, end the session,
 * then drop every cached response and paused mutation. The cache keeps its
 * owner: an action still under way can write its answer after the cache was
 * cleared, and the next account clears that before it reads anything.
 */
export function signOut(): Promise<void> {
	return runSignOut({
		clearCache: clearQueryCache,
		clearDeviceNotifications,
		deleteRemoteToken: unregisterPushToken,
		disableOsPush,
		endSession: () =>
			endSessionOrOwe({
				end: async () => {
					const { error } = await authClient.signOut({
						fetchOptions: { timeout: END_SESSION_TIMEOUT_MS },
					});
					return !error;
				},
				owed: owedSignOuts,
				readCookie: sessionCookie,
			}),
	});
}
