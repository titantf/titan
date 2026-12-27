import { holdPage } from "@/lib/left-account";

/**
 * What this browser does once its own session has ended (signed out, or
 * revoked in the device list). A full page load, not a client navigation:
 * nothing of the signed-in user may stay in memory. Clearing the query cache
 * leaves mounted observers on their removed queries, so the rail kept showing
 * the name and balances until its next poll, which the live stream stretches
 * to minutes.
 */
export async function leaveSignedOut(): Promise<void> {
	holdPage();
	const { dropPushOnSignOut } = await import("@/lib/browser-push");
	await dropPushOnSignOut();
	window.location.assign("/");
}
