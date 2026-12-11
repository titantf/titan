"use client";

import { cn } from "cn";

import { type SidebarPartProps, sidebarSlot, useSidebarPart } from "./part";

/** A nested list under a menu item, indented with a guide line. */
export const SidebarMenuSub = sidebarSlot(
	"ul",
	"menu-sub",
	"mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-sidebar-border border-l px-2.5 py-0.5 group-data-[collapsible=icon]:hidden"
);

export const SidebarMenuSubItem = sidebarSlot(
	"li",
	"menu-sub-item",
	"group/menu-sub-item relative"
);

export function SidebarMenuSubButton({
	render,
	size = "md",
	isActive = false,
	className,
	...props
}: SidebarPartProps<"a"> & {
	size?: "sm" | "md";
	isActive?: boolean;
}) {
	return useSidebarPart({
		className: cn(
			"flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md px-2 text-sidebar-foreground outline-hidden ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-active:bg-sidebar-accent data-[size=md]:text-sm data-[size=sm]:text-xs data-active:text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-sidebar-accent-foreground",
			className
		),
		part: "menu-sub-button",
		props,
		render,
		state: { active: isActive, size },
		tag: "a",
	});
}
