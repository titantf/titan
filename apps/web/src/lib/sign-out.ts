/** Asks the API to end this browser's session. */
async function askSignOut(): Promise<{ error: unknown }> {
	// Loaded on demand: keeps better-auth out of the shell's first-load JS.
	const { authClient } = await import("@/lib/auth-client");
	return await authClient.signOut();
}

/**
 * Ends this browser's session. False when it may still be signed in: the API
 * refused, or was never reached. Without a connection the auth client throws
 * instead of answering, and so does loading it.
 */
export async function endSession(ask = askSignOut): Promise<boolean> {
	try {
		const { error } = await ask();
		return !error;
	} catch {
		return false;
	}
}
