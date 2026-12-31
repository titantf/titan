import { StatusScreen } from "@/components/core/status-screen";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { FULL_SIGN_IN_LINE } from "@/lib/full-sign-in";

/**
 * What an error boundary shows when a page needs the normal Steam sign-in
 * (lib/full-sign-in.ts `needsFullSignIn`): the way to it, back to the same
 * page. Not a broken page, so it has no code, no ref, no "Try again" and no
 * `data-error-boundary` mark.
 */
export function FullSignInScreen() {
	return (
		<StatusScreen art="veterans" title={FULL_SIGN_IN_LINE}>
			<SteamSignInButton limited size="default" />
		</StatusScreen>
	);
}
