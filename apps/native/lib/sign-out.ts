import AsyncStorage from "@react-native-async-storage/async-storage";

import { authClient } from "@/lib/auth-client";
import {
	clearDeviceNotifications,
	disableOsPush,
	unregisterPushToken,
} from "@/lib/push";
import { clearQueryCache } from "@/lib/query-client";
import { releaseCacheOwner } from "@/lib/session-gate";
import { runSignOut } from "@/lib/sign-out-steps";

/**
 * Sign out (see `runSignOut`): remove this device's push token while the
 * session still authorizes the DELETE (or stop OS delivery when it cannot),
 * clear the old account's notifications and reminders, end the session,
 * then drop every cached response, paused mutation and the cache owner.
 */
export function signOut(): Promise<void> {
	return runSignOut({
		clearCache: async () => {
			await clearQueryCache();
			await releaseCacheOwner(AsyncStorage);
		},
		clearDeviceNotifications,
		deleteRemoteToken: unregisterPushToken,
		disableOsPush,
		endSession: async () => {
			await authClient.signOut();
		},
	});
}
