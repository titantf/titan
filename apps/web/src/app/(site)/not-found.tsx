import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";

import { BackButton } from "@/components/core/back-button";
import { StatusScreen } from "@/components/core/status-screen";

/** 404 inside the site shell (sidebar + top bar) for `notFound()` in (site) pages. */
export default function SiteNotFound() {
	return (
		<StatusScreen
			code="404"
			description="This page probably used to exist, but it does not now."
			title="Not Found"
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
