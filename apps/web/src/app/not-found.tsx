import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";

import { StatusScreen } from "@/components/core/status-screen";
import { missingTitle } from "@/lib/seo";

/*
 * Still rendered on the server; a chunk of its own on the client, because
 * this page is part of every page's first load and a static import made that
 * carry a second copy of the button, icon and logo code the site shell has.
 */
const BackButton = dynamic(() =>
	import("@/components/core/back-button").then((m) => m.BackButton)
);
const StatusHeader = dynamic(() =>
	import("@/components/core/status-header").then((m) => m.StatusHeader)
);

export const metadata: Metadata = { title: missingTitle("Page not found") };

/** 404 for an address no part of the site has, so without the site's menu. */
export default function NotFound() {
	return (
		<>
			<StatusHeader />
			<main>
				<StatusScreen
					art="kitchen"
					code="404"
					description="The link may be wrong, or the page was removed."
					title="Page not found"
				>
					<BackButton />
					<Link className={buttonVariants({ size: "sm" })} href="/">
						Home
					</Link>
					<Link
						className={buttonVariants({ size: "sm", variant: "outline" })}
						href="/search"
					>
						Search
					</Link>
				</StatusScreen>
			</main>
		</>
	);
}
