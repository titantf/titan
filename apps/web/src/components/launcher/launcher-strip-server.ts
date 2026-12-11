import { cookies } from "next/headers";

import { LAUNCHER_STRIP_CLOSED, LAUNCHER_STRIP_COOKIE } from "./launcher-strip";

/** Whether this visitor closed the compact strip (read from the request). */
export async function isLauncherStripClosed(): Promise<boolean> {
	const store = await cookies();
	return store.get(LAUNCHER_STRIP_COOKIE)?.value === LAUNCHER_STRIP_CLOSED;
}
