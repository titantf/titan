import { platform } from "@/lib/platform";
import { currentPath, steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

/** One toast id, so a burst of 401s shows one message. */
export const SIGNED_OUT_TOAST_ID = "signed-out";
export const SIGNED_OUT_MESSAGE = "You are signed out. Sign in to continue.";

/**
 * The one 401 message of the web client: what happened plus a "Sign in"
 * action back to the current page (was: "Please sign in first." /
 * "You are not logged in!" with no way forward).
 */
export function toastSignedOut() {
	toast.error(SIGNED_OUT_MESSAGE, {
		action: {
			label: "Sign in",
			onClick: () => platform().signIn(steamSignInUrl(currentPath())),
		},
		id: SIGNED_OUT_TOAST_ID,
	});
}
