import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { BackButton } from "@/components/core/back-button";
import { StatusScreen } from "@/components/core/status-screen";

/**
 * The 404 of one kind of page (a map, a server, a guild): says what is
 * missing and leads to the list it belongs in.
 */
export function MissingScreen({
	description,
	href,
	label,
	title,
}: {
	description: string;
	/** The list this thing belongs in. */
	href: Route;
	label: string;
	title: string;
}) {
	return (
		<StatusScreen
			art="kitchen"
			code="404"
			description={description}
			title={title}
		>
			<BackButton />
			<Link className={buttonVariants({ size: "sm" })} href={href}>
				{label}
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
