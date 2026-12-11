"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as React from "react";

import { useSidebarLayout } from "./context";
import {
	SIDEBAR_ACTION_CLASS,
	type SidebarPartProps,
	sidebarSlot,
	useSidebarPart,
} from "./part";

/**
 * A badge or action placed beside a menu button follows that button: it turns
 * the accent colour on the button's hover and lines up with the button's size.
 */
const BESIDE_MENU_BUTTON_CLASS =
	"peer-hover/menu-button:text-sidebar-accent-foreground peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1";

export const SidebarMenu = sidebarSlot(
	"ul",
	"menu",
	"flex w-full min-w-0 flex-col gap-0"
);

export const SidebarMenuItem = sidebarSlot(
	"li",
	"menu-item",
	"group/menu-item relative"
);

const sidebarMenuButtonVariants = cva(
	"peer/menu-button group/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 group-has-data-[sidebar=menu-action]/menu-item:pr-8 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! [&>span:last-child]:truncate [&_svg]:size-4 [&_svg]:shrink-0",
	{
		defaultVariants: {
			size: "default",
			variant: "default",
		},
		variants: {
			size: {
				default: "h-8 text-sm",
				lg: "h-12 text-sm group-data-[collapsible=icon]:p-0!",
				sm: "h-7 text-xs",
			},
			variant: {
				default: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
				outline:
					"bg-background shadow-[0_0_0_1px_var(--sidebar-border)] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:shadow-[0_0_0_1px_var(--sidebar-accent)]",
			},
		},
	}
);

export function SidebarMenuButton({
	render,
	isActive = false,
	variant = "default",
	size = "default",
	tooltip,
	className,
	...props
}: SidebarPartProps<"button"> & {
	isActive?: boolean;
	tooltip?: string | React.ComponentProps<typeof TooltipContent>;
} & VariantProps<typeof sidebarMenuButtonVariants>) {
	const { isMobile, state } = useSidebarLayout();
	// The tooltip only shows on the collapsed desktop rail. Skip its tree
	// everywhere else: building ~30 Tooltip roots made opening the phone
	// drawer a 400+ ms interaction (webperf-mobile-sidebar-inp).
	const withTooltip = Boolean(tooltip) && !isMobile && state === "collapsed";
	const comp = useSidebarPart({
		className: cn(sidebarMenuButtonVariants({ size, variant }), className),
		part: "menu-button",
		props,
		render: withTooltip ? <TooltipTrigger render={render} /> : render,
		state: { active: isActive, size },
		tag: "button",
	});

	if (!(withTooltip && tooltip)) {
		return comp;
	}

	const content = typeof tooltip === "string" ? { children: tooltip } : tooltip;

	return (
		<Tooltip>
			{comp}
			<TooltipContent align="center" side="right" {...content} />
		</Tooltip>
	);
}

export function SidebarMenuAction({
	className,
	render,
	showOnHover = false,
	...props
}: SidebarPartProps<"button"> & {
	showOnHover?: boolean;
}) {
	return useSidebarPart({
		className: cn(
			"absolute top-1.5 right-1",
			SIDEBAR_ACTION_CLASS,
			BESIDE_MENU_BUTTON_CLASS,
			showOnHover &&
				"group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 aria-expanded:opacity-100 peer-data-active/menu-button:text-sidebar-accent-foreground md:opacity-0",
			className
		),
		part: "menu-action",
		props,
		render,
		tag: "button",
	});
}

export const SidebarMenuBadge = sidebarSlot(
	"div",
	"menu-badge",
	cn(
		"pointer-events-none absolute right-1 flex h-5 min-w-5 select-none items-center justify-center rounded-md px-1 font-medium text-sidebar-foreground text-xs tabular-nums group-data-[collapsible=icon]:hidden peer-data-active/menu-button:text-sidebar-accent-foreground",
		BESIDE_MENU_BUTTON_CLASS
	)
);

export function SidebarMenuSkeleton({
	className,
	showIcon = false,
	...props
}: React.ComponentProps<"div"> & {
	showIcon?: boolean;
}) {
	// Random width between 50 to 90%.
	const [width] = React.useState(
		() => `${Math.floor(Math.random() * 40) + 50}%`
	);

	return (
		<div
			className={cn("flex h-8 items-center gap-2 rounded-md px-2", className)}
			data-sidebar="menu-skeleton"
			data-slot="sidebar-menu-skeleton"
			{...props}
		>
			{showIcon && (
				<Skeleton
					className="size-4 rounded-md"
					data-sidebar="menu-skeleton-icon"
				/>
			)}
			<Skeleton
				className="h-4 max-w-(--skeleton-width) flex-1"
				data-sidebar="menu-skeleton-text"
				style={
					{
						"--skeleton-width": width,
					} as React.CSSProperties
				}
			/>
		</div>
	);
}
