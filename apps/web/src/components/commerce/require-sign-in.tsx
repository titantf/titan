import type { ReactNode } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

/**
 * Server-side sign-in gate for commerce pages: signed-in users get the page
 * in the first response, signed-out users the shared sign-in state.
 */
export async function RequireSignIn({
	children,
	callbackURL,
	description,
	title,
	nav,
	preview,
}: {
	children: ReactNode;
	callbackURL: string;
	/** What the page is for: a visitor reads it before they sign in. */
	description: string;
	title: string;
	/** The section's SubNav, above the title as on the signed-in page. */
	nav?: ReactNode;
	/** Shown above the sign-in state to signed-out visitors (the empty wallet, #968). */
	preview?: ReactNode;
}) {
	if (await getMe()) {
		return children;
	}
	return (
		<PageContainer>
			{nav}
			<PageHeader title={title} />
			{preview}
			<SignInRequired callbackURL={callbackURL} description={description} />
		</PageContainer>
	);
}
