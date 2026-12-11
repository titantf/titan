"use client";

import { hasRole } from "@hype/auth/role-rank";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useMe } from "@/hooks/use-me";

import { EVENTS_NAV } from "./events-nav-items";

/** Sub-navigation shared by the events pages (legacy Townhall header menu). */
export function EventsNav() {
	const pathname = usePathname();
	const { data: me } = useMe();
	const staff = hasRole(me?.user.role, "mod");
	return (
		<div className="mb-5 flex flex-wrap items-end justify-between gap-2 border-b">
			<nav
				aria-label="Events"
				className="-mb-px flex gap-1 overflow-x-auto text-sm"
			>
				{EVENTS_NAV.filter((l) => (!l.auth || me) && (!l.staff || staff)).map(
					(l) => {
						const active = pathname === l.href;
						return (
							<Link
								aria-current={active ? "page" : undefined}
								className={cn(
									"text-muted-foreground hover:text-foreground border-b-2 px-2 py-2 whitespace-nowrap transition-colors",
									active
										? "border-foreground text-foreground"
										: "border-transparent"
								)}
								href={l.href}
								key={l.href}
							>
								{l.label}
							</Link>
						);
					}
				)}
			</nav>
			{me ? (
				<Link
					className={cn(buttonVariants({ size: "sm" }), "mb-2")}
					href="/events/new"
				>
					<PlusIcon /> New event
				</Link>
			) : null}
		</div>
	);
}
