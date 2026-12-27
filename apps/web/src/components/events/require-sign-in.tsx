import type { ReactNode } from "react";

import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

/**
 * Server-side sign-in gate for events / workshop pages: children for
 * signed-in users, the shared sign-in state (back to `callbackURL`) otherwise.
 */
export async function RequireSignIn({
	callbackURL,
	children,
	description,
}: {
	callbackURL: string;
	children: ReactNode;
	/** What the page is for: a visitor reads it before they sign in. */
	description: string;
}) {
	const me = await getMe();
	if (!me) {
		return (
			<SignInRequired callbackURL={callbackURL} description={description} />
		);
	}
	return children;
}
