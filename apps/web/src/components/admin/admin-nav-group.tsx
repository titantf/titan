"use client";

import type { StaffQueues } from "@hype/contracts/staff-queues";
import {
	SidebarGroup,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from "@hype/ui/components/sidebar";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useId } from "react";

import type { AdminNavGroup as NavGroup } from "@/config/admin-nav";

/**
 * Rows as large as the site's own nav (40px, 16px words, 20px icons), on the
 * page's background with a soft fill for the current page. In the collapsed
 * rail a row is a 40px square: the current page keeps a stronger fill and a
 * bolder icon so it still stands out without its word.
 */
export const ADMIN_ROW =
	"h-10 gap-3 rounded-xl px-3 text-[16px] text-foreground/80 tracking-[-0.01em] hover:bg-foreground/[0.05] hover:text-foreground active:bg-foreground/[0.07] data-active:bg-foreground/[0.08] data-active:font-semibold data-active:text-foreground [&_svg]:size-5 [&_svg]:stroke-[1.8] data-active:[&_svg]:stroke-[2.4] group-data-[collapsible=icon]:size-10! group-data-[collapsible=icon]:p-2.5! group-data-[collapsible=icon]:data-active:bg-foreground/[0.12]";

/** One titled group of the staff nav; its heading folds it (not in the rail). */
export function AdminNavGroup({
	activeHref,
	folded,
	group,
	onFold,
	queues,
}: {
	activeHref: string | null;
	folded: boolean;
	group: NavGroup;
	onFold: (title: string) => void;
	queues: StaffQueues | undefined;
}) {
	const { isMobile, state } = useSidebar();
	const rail = state === "collapsed" && !isMobile;
	// The rail has no headings to unfold with, so it lists every page.
	const open = rail || !folded;
	const listId = useId();

	return (
		<SidebarGroup className="px-1 py-1.5">
			<SidebarGroupLabel
				className="h-9 gap-2 rounded-xl px-3 font-bold font-display text-[13px] text-muted-foreground uppercase tracking-[0.1em] hover:bg-foreground/[0.05] hover:text-foreground group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:-mt-9 [&>svg]:size-4"
				render={
					<button
						aria-controls={listId}
						aria-expanded={open}
						onClick={() => onFold(group.title)}
						tabIndex={rail ? -1 : undefined}
						type="button"
					/>
				}
			>
				<span className="flex-1 text-left">{group.title}</span>
				<ChevronDownIcon
					aria-hidden="true"
					className={cn(
						"transition-transform duration-200 motion-reduce:transition-none",
						!open && "-rotate-90"
					)}
				/>
			</SidebarGroupLabel>
			<SidebarMenu className="gap-0.5" hidden={!open} id={listId}>
				{group.items.map((item) => {
					const waiting = item.queue ? (queues?.[item.queue] ?? 0) : 0;
					const active = item.href === activeHref;
					return (
						<SidebarMenuItem key={item.href}>
							<SidebarMenuButton
								aria-current={active ? "page" : undefined}
								className={ADMIN_ROW}
								isActive={active}
								render={<Link href={item.href} />}
								tooltip={
									waiting > 0 ? `${item.title}: ${waiting} waiting` : item.title
								}
							>
								<item.icon aria-hidden="true" />
								<span>{item.title}</span>
							</SidebarMenuButton>
							{waiting > 0 ? (
								<SidebarMenuBadge className="top-2.5 right-2.5 font-semibold text-[13px] text-warning peer-hover/menu-button:text-warning peer-data-active/menu-button:text-warning">
									<span className="sr-only">Waiting: </span>
									{waiting > 99 ? "99+" : String(waiting)}
								</SidebarMenuBadge>
							) : null}
						</SidebarMenuItem>
					);
				})}
			</SidebarMenu>
		</SidebarGroup>
	);
}
