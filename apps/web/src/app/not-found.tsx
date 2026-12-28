import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";

import { StatusScreen } from "@/components/core/status-screen";
import { missingTitle } from "@/lib/seo";

/*
 * Still rendered on the server; a chunk of its own on the client, because
 * this page is part of every page's first load and a static import made that
 * carry a second copy of the button and icon code the site shell has.
 */
const BackButton = dynamic(() =>
	import("@/components/core/back-button").then((m) => m.BackButton)
);

export const metadata: Metadata = { title: missingTitle("Page not found") };

export default function NotFound() {
	return (
		<StatusScreen
			code="404"
			description="The link may be wrong, or the page was removed."
			title="Page not found"
		>
			<BackButton />
			<Link className={buttonVariants({ size: "sm" })} href="/">
				Home
			</Link>
		</StatusScreen>
	);
}
