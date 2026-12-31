import type { Metadata } from "next";

import { AuthShell } from "@/components/site/auth-shell";
import { privateMetadata } from "@/lib/seo";

import { LinkSignIn } from "./link-sign-in";

export const metadata: Metadata = {
	...privateMetadata({
		description:
			"Signs you in to titan.tf with the link from your sign-in email.",
		path: "/login/link",
		title: "Sign in with your link",
	}),
	// The token is in the fragment, which browsers never send; this keeps
	// even the page URL out of any outbound Referer.
	referrer: "no-referrer",
};

/** Opened from the sign-in email (#208): `/login/link#t=<token>`. */
export default function LoginLinkPage() {
	return (
		<AuthShell>
			<LinkSignIn />
		</AuthShell>
	);
}
