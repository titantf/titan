"use client";

import { cn } from "cn";

import {
	SIDEBAR_ACTION_CLASS,
	type SidebarPartProps,
	sidebarSlot,
	useSidebarPart,
} from "./part";

/** A titled section of the sidebar (label, optional action, content). */
export const SidebarGroup = sidebarSlot(
	"div",
	"group",
	"relative flex w-full min-w-0 flex-col p-2"
);

export const SidebarGroupContent = sidebarSlot(
	"div",
	"group-content",
	"w-full text-sm"
);

export function SidebarGroupLabel({
	className,
	render,
	...props
}: SidebarPartProps<"div">) {
	return useSidebarPart({
		className: cn(
			"flex h-8 shrink-0 items-center rounded-md px-2 font-medium text-sidebar-foreground/70 text-xs outline-hidden ring-sidebar-ring transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-2 group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0 [&>svg]:size-4 [&>svg]:shrink-0",
			className
		),
		part: "group-label",
		props,
		render,
		tag: "div",
	});
}

export function SidebarGroupAction({
	className,
	render,
	...props
}: SidebarPartProps<"button">) {
	return useSidebarPart({
		className: cn("absolute top-3.5 right-3", SIDEBAR_ACTION_CLASS, className),
		part: "group-action",
		props,
		render,
		tag: "button",
	});
}
