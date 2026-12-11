import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { ReactNode } from "react";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

/**
 * Shared signed-out state. Gate on the server with `getMe()` (lib/session)
 * and render this instead of the page body, so signed-in users get data in
 * the first HTML response (no client me → data waterfall).
 */
export function SignInRequired({
	title = "Sign in required",
	description = "Sign in with Steam to continue.",
	callbackURL,
	children,
}: {
	title?: string;
	description?: ReactNode;
	callbackURL?: string;
	children?: ReactNode;
}) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{description}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<SteamSignInButton callbackURL={callbackURL} size="default" />
				{children}
			</EmptyContent>
		</Empty>
	);
}
