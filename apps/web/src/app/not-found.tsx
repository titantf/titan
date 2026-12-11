import { buttonVariants } from "@hype/ui/components/button";
import dynamic from "next/dynamic";
import Link from "next/link";

import { StatusScreen } from "@/components/core/status-screen";

/*
 * Still rendered on the server; a chunk of its own on the client, because
 * this page is part of every page's first load and a static import made that
 * carry a second copy of the button and icon code the site shell has.
 */
const BackButton = dynamic(() =>
	import("@/components/core/back-button").then((m) => m.BackButton)
);

export default function NotFound() {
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
		</StatusScreen>
	);
}
