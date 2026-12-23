"use client";

import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
} from "@hype/ui/components/empty";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { FULL_SIGN_IN_LINE } from "@/lib/full-sign-in";

/**
 * In place of what the in-game sign-in may not show (403 `SCOPE`, #1561): one
 * plain line and "Continue with Steam" back to this page. `QueryError` draws
 * it for that answer. `className` replaces the dashed frame, as there.
 */
export function FullSignIn({
	callbackURL,
	className = "border border-dashed",
}: {
	callbackURL?: string;
	className?: string;
}) {
	return (
		<Empty className={className}>
			<EmptyHeader>
				<EmptyDescription>{FULL_SIGN_IN_LINE}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<SteamSignInButton callbackURL={callbackURL} limited size="default" />
			</EmptyContent>
		</Empty>
	);
}
