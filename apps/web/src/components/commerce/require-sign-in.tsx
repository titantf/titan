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
	title,
	nav,
}: {
	children: ReactNode;
	callbackURL: string;
	title: string;
	/** The section's SubNav, above the title as on the signed-in page. */
	nav?: ReactNode;
}) {
	if (await getMe()) {
		return children;
	}
	return (
		<PageContainer>
			{nav}
			<PageHeader title={title} />
			<SignInRequired callbackURL={callbackURL} />
		</PageContainer>
	);
}
