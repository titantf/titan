"use client";

import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { ReactNode } from "react";

import { FullSignIn } from "@/components/site/full-sign-in";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useInGame } from "@/hooks/use-in-game";
import { FULL_SIGN_IN_LINE } from "@/lib/full-sign-in";

/**
 * Shared signed-out state. Gate on the server with `getMe()` (lib/session)
 * and render this instead of the page body, so signed-in users get data in
 * the first HTML response (no client me → data waterfall). A player signed in
 * from the game is not signed out: they see "Continue with Steam" (#1561).
 */
export function SignInRequired({
	title = "Sign in required",
	description = "Sign in with Steam to continue.",
	callbackURL,
	children,
	action,
	variant = "page",
}: {
	title?: string;
	description?: ReactNode;
	callbackURL?: string;
	children?: ReactNode;
	/** The verb the sign-in unlocks: the button reads "Sign in to <action>". */
	action?: string;
	/**
	 * `bar`: one row for a slim surface such as the floating composer: the
	 * description beside the button, no title.
	 */
	variant?: "page" | "bar";
}) {
	const inGame = useInGame();
	const label = action ? `Sign in to ${action}` : undefined;
	const line = inGame ? FULL_SIGN_IN_LINE : description;
	if (variant === "bar") {
		// The button names the action; the line beside it only fits on wider
		// screens (a phone keeps it for screen readers).
		return (
			<div className="flex min-h-10 items-center justify-end gap-3 py-0.5 pl-2 sm:justify-between">
				<p className="min-w-0 text-muted-foreground text-sm max-sm:sr-only">
					{line}
				</p>
				<SteamSignInButton
					callbackURL={callbackURL}
					className="shrink-0 rounded-full"
					label={label}
					size="sm"
				/>
				{children}
			</div>
		);
	}
	if (inGame) {
		return <FullSignIn callbackURL={callbackURL} />;
	}
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{description}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<SteamSignInButton
					callbackURL={callbackURL}
					label={label}
					size="default"
				/>
				{children}
			</EmptyContent>
		</Empty>
	);
}
