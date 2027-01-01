import { safeReturnPath } from "@hype/contracts/return-page";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { EmailLinkForm } from "@/components/site/email-link-form";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { isConnectLogin } from "@/lib/connect-login";

const ERRORS: Record<string, string> = {
	account_moved:
		"This account was moved to another Steam account. Sign in with that one.",
	banned_user: "This account is banned.",
	motd_expired:
		"This sign-in link from the game no longer works. Open the page again in the game, or sign in here.",
	steam_state_expired: "Your sign-in session expired. Please try again.",
	steam_state_mismatch: "Your sign-in session expired. Please try again.",
	steam_verification_failed: "Steam could not verify your sign-in.",
	too_many_sign_ins:
		"Too many sign-ins were started from your network. Wait a minute, then try again.",
};

const LINK_CALLBACKS = [
	["/api/auth/callback/discord?", "Discord"],
	["/api/auth/callback/github?", "GitHub"],
] as const;

/** The query /login takes. */
export interface SignInParams {
	ban?: string;
	callbackURL?: string;
	error?: string;
}

/**
 * What sign-in says and does, shared by the /login page (a direct visit)
 * and the dialog that opens it over the current page (#462). `title` is the
 * heading (the page's h1, the dialog's title); `signIn` replaces both ways to
 * sign in when the caller knows a better place to come back to.
 */
export function SignInPanel({
	params: { ban, callbackURL, error },
	signIn,
	title,
}: {
	params: SignInParams;
	signIn?: ReactNode;
	title: ReactNode;
}) {
	// Ban token from the refused Steam sign-in: lets /banned show this
	// player's own ban and take an appeal without a session.
	const bannedHref = ban
		? `/banned?${new URLSearchParams({ ban }).toString()}`
		: "/banned";
	const safeCallback = safeReturnPath(callbackURL) ?? "/";
	// A Discord/GitHub link approved in a browser that is not signed in comes
	// here first, then goes back to finish (#786).
	const linking = LINK_CALLBACKS.find(([path]) =>
		safeCallback.startsWith(path)
	)?.[1];
	return (
		<>
			<div className="space-y-1">
				{title}
				<p className="text-muted-foreground text-sm">
					{linking
						? `Sign in with the Steam account you are connecting ${linking} to, and it finishes here.`
						: "Titan uses your Steam account. We never see your password."}
				</p>
			</div>
			{error ? (
				<p
					className="rounded-md bg-destructive/10 px-3 py-2 text-destructive text-sm"
					role="alert"
				>
					{ERRORS[error] ?? "Sign-in failed. Please try again."}
					{error === "banned_user" ? (
						<>
							{" "}
							<Link className="underline" href={bannedHref as Route}>
								Details and appeal
							</Link>
						</>
					) : null}
				</p>
			) : null}
			{signIn ?? (
				<>
					<SteamSignInButton
						callbackURL={safeCallback}
						className="w-full"
						size="lg"
					/>
					{/* A one-time link to a confirmed email (#208); linking needs Steam. */}
					{linking ? null : <EmailLinkForm callbackURL={safeCallback} />}
					{/* An emailed link only ever goes on to a page (safeReturnPage). */}
					{isConnectLogin(safeCallback) ? (
						<p className="text-muted-foreground text-xs">
							Another app sent you here. An emailed link signs you in to Titan
							only: after that, go back to the app and sign in there again.
						</p>
					) : null}
				</>
			)}
			<p className="text-muted-foreground text-xs">
				By signing in you agree to the{" "}
				<Link className="underline" href="/terms">
					Terms
				</Link>
				,{" "}
				<Link className="underline" href="/privacy">
					Privacy Policy
				</Link>{" "}
				and{" "}
				<Link className="underline" href="/rules">
					Rules
				</Link>
				.
			</p>
		</>
	);
}
