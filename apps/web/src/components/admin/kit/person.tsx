import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { smallAvatar } from "@/lib/avatar";

/** The staff page of a player. */
export const staffPlayerHref = (id: string) => `/admin/users/${id}` as Route;

/**
 * A player in a staff list: face, name, one quiet line under it (SteamID,
 * username, or what they did). Links to the player's staff page when `id` is given.
 */
export function Person({
	name,
	avatar,
	id,
	sub,
	size = "md",
	className,
}: {
	name: string;
	avatar?: string | null;
	/** User id; makes the name a link to /admin/users/:id. */
	id?: string | null;
	sub?: ReactNode;
	size?: "sm" | "md";
	className?: string;
}) {
	const body = (
		<>
			<Avatar className={size === "sm" ? "size-6" : "size-9"}>
				<AvatarImage alt="" src={smallAvatar(avatar)} />
				<ClassAvatarFallback seed={name} />
			</Avatar>
			<span className="min-w-0">
				<span className="block truncate font-medium group-hover/person:underline">
					{name}
				</span>
				{sub ? (
					<span className="block truncate text-muted-foreground text-xs tabular-nums">
						{sub}
					</span>
				) : null}
			</span>
		</>
	);
	const classes = cn(
		"group/person flex min-w-0 max-w-64 items-center gap-2.5",
		className
	);
	return id ? (
		<Link className={classes} href={staffPlayerHref(id)}>
			{body}
		</Link>
	) : (
		<span className={classes}>{body}</span>
	);
}
