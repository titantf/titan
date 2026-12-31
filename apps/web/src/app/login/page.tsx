import type { Metadata } from "next";

import { AuthShell } from "@/components/site/auth-shell";
import {
	SignInPanel,
	type SignInParams,
} from "@/components/site/sign-in-panel";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"Sign in to titan.tf with your Steam account: your inventory, your level and your friends.",
	path: "/login",
	title: "Sign in",
});

/**
 * /login on a direct visit or a refresh. A link inside the site opens the
 * same panel in a dialog over the page instead (app/(site)/@modal/(.)login,
 * #462).
 */
export default async function LoginPage({
	searchParams,
}: {
	searchParams: Promise<SignInParams>;
}) {
	const params = await searchParams;
	return (
		<AuthShell>
			<SignInPanel
				params={params}
				title={
					<h1 className="font-semibold text-lg tracking-tight">Sign in</h1>
				}
			/>
		</AuthShell>
	);
}
