import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

/**
 * On the admin card for a player who isn't a moderator (#1509): admin is the
 * step after moderator, so the way in is the moderator application.
 */
export function AdminAfterModerator({
	canApply,
}: {
	/** The moderator application is open to them (no application waiting). */
	canApply: boolean;
}) {
	return (
		<div className="space-y-2">
			<p className="rounded-xl bg-tint px-3 py-2 text-muted-foreground text-sm">
				Admin comes after Moderator. Become a moderator first, and this
				application opens for you.
			</p>
			{canApply ? (
				<Link
					className={buttonVariants({ variant: "outline" })}
					href={"/apply?position=moderator" as Route}
				>
					Apply for moderator
				</Link>
			) : null}
		</div>
	);
}
