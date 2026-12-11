// The Steam plugin's `onSignIn`: the first-sign-in hook (the API server's
// welcome notification), then the Profile upsert. The hook is optional
// extra work: whatever it throws is logged and swallowed, so sign-in never
// depends on it. The Profile upsert is part of sign-in and still throws.
import type { SteamSignInEvent } from "../plugins/steam";

/** Runs once per player, on the sign-in that created their Steam login. */
export type FirstSignInHook = (event: SteamSignInEvent) => Promise<void> | void;

type LogError = (message: string, error: unknown) => void;

export function steamSignInHandler({
	ensureProfile,
	logError,
	onFirstSignIn,
}: {
	ensureProfile: (event: SteamSignInEvent) => Promise<void>;
	logError: LogError;
	onFirstSignIn?: FirstSignInHook | undefined;
}): (event: SteamSignInEvent) => Promise<void> {
	return async (event) => {
		// Before the Profile upsert: a failed upsert fails this sign-in, and the
		// retry is no longer the first one, so the hook would never run.
		if (event.firstSignIn && onFirstSignIn) {
			try {
				await onFirstSignIn(event);
			} catch (error) {
				logError("first sign-in hook failed", error);
			}
		}
		await ensureProfile(event);
	};
}
