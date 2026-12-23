import type { Metadata } from "next";
import Link from "next/link";

import { Logo } from "@/components/site/logo";
import {
	SignInPanel,
	type SignInParams,
} from "@/components/site/sign-in-panel";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "Sign in" };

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
		// Centred in the window; on a short screen the card still clears the
		// top by the site's page top (24px on a phone, 40px from `md`).
		<main className="flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-6 md:py-10">
			<Link
				aria-label="Titan home"
				className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href="/"
			>
				<Logo className="text-[4rem]" />
			</Link>
			<div className="w-full max-w-sm space-y-4 rounded-xl bg-tint p-6">
				<SignInPanel
					params={params}
					title={
						<h1 className="font-semibold text-lg tracking-tight">Sign in</h1>
					}
				/>
			</div>
		</main>
	);
}
