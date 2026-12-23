import type { Metadata } from "next";
import Link from "next/link";

import { Logo } from "@/components/site/logo";
import { NOINDEX } from "@/lib/seo";

import { LinkSignIn } from "./link-sign-in";

export const metadata: Metadata = {
	...NOINDEX,
	// The token is in the fragment, which browsers never send; this keeps
	// even the page URL out of any outbound Referer.
	referrer: "no-referrer",
	title: "Sign in with your link",
};

/** Opened from the sign-in email (#208): `/login/link#t=<token>`. */
export default function LoginLinkPage() {
	return (
		<main className="flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-6 md:py-10">
			<Link
				aria-label="Titan home"
				className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href="/"
			>
				<Logo className="text-[4rem]" />
			</Link>
			<div className="w-full max-w-sm space-y-4 rounded-xl bg-tint p-6">
				<LinkSignIn />
			</div>
		</main>
	);
}
