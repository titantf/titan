import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { BackButton } from "@/components/core/back-button";
import { StatusScreen } from "@/components/core/status-screen";
import { missingTitle } from "@/lib/seo";

export const metadata: Metadata = { title: missingTitle("Page not found") };

/** 404 inside the site shell (sidebar + top bar) for `notFound()` in (site) pages. */
export default function SiteNotFound() {
	return (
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
	);
}
