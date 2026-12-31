// The one sign-in that waits in the browser (src-tauri/src/auth/pending.rs),
// whatever asked for it: a card, the Account page or a titan.tf page inside
// the launcher. So there is one timer too, and it starts again each time the
// browser is opened (#5397).
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { useEvent } from "./queries";
import { signInErrorText } from "./sign-in-error";
import { call, errorMessage } from "./tauri";

/** Matches `SIGN_IN_TTL`, the app's own limit. */
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000;

/** Runs while a sign-in waits. */
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const subscribe = (notify: () => void) => {
	listeners.add(notify);
	return () => {
		listeners.delete(notify);
	};
};

function setTimer(next: typeof timer) {
	if (timer !== null) {
		clearTimeout(timer);
	}
	timer = next;
	for (const notify of listeners) {
		notify();
	}
}

/** True until the browser comes back, or the sign-in fails or is given up. */
export const useSignInWaits = () =>
	useSyncExternalStore(subscribe, () => timer !== null);

/** The sign-in ended: it worked, or it didn't. */
export const stopWaiting = () => setTimer(null);

/**
 * Opens the browser: for a new sign-in, or again for the one that waits. That
 * one still counts when the browser can't be opened a second time.
 */
export async function openSignIn() {
	const waited = timer !== null;
	setTimer(
		setTimeout(() => {
			// Not cancelled: a link that still comes gets an answer (#5398).
			stopWaiting();
			toast.error(signInErrorText("expired"));
		}, SIGN_IN_TIMEOUT_MS)
	);
	try {
		await call("start_sign_in");
	} catch (error) {
		if (!waited) {
			stopWaiting();
		}
		throw error;
	}
}

export function cancelSignIn() {
	stopWaiting();
	call("cancel_sign_in").catch(() => undefined);
}

/** "Sign in" on a titan.tf page inside the launcher. */
export function signInFromPage() {
	openSignIn()
		.then(() => toast.info("Continue signing in in your browser"))
		.catch((error: unknown) => toast.error(errorMessage(error)));
}

/**
 * Says why a sign-in didn't work: now, and at the start, since a failed one
 * also brings back a window that was closed to the tray.
 */
export function useSignInErrors() {
	const show = useCallback(() => {
		call("take_sign_in_error")
			.then((code) => {
				if (code) {
					stopWaiting();
					toast.error(signInErrorText(code));
				}
			})
			.catch(() => undefined);
	}, []);
	useEvent("auth://error", show);
	useEffect(show, [show]);
}
