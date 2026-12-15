"use client";

import { cn } from "cn";
import * as React from "react";

import { useSidebar } from "./context";

const SIDEBAR_WIDTH_MOBILE = "18rem";

// The phone drawer (Base UI Dialog) is fetched the first time it opens, so it
// is not part of every page's first-load JS.
const SidebarMobileSheet = React.lazy(() => import("../sidebar-mobile-sheet"));

/**
 * The sidebar itself: a fixed rail on desktop (offcanvas or icon collapse), the
 * lazy drawer on phones, or a plain column when `collapsible="none"`.
 */
export function Sidebar({
	side = "left",
	variant = "sidebar",
	collapsible = "offcanvas",
	className,
	children,
	dir,
	...props
}: React.ComponentProps<"div"> & {
	side?: "left" | "right";
	variant?: "sidebar" | "floating" | "inset";
	collapsible?: "offcanvas" | "icon" | "none";
}) {
	const { isMobile, state, openMobile, setOpenMobile } = useSidebar();

	if (collapsible === "none") {
		return (
			<div
				className={cn(
					"flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground",
					className
				)}
				data-slot="sidebar"
				{...props}
			>
				{children}
			</div>
		);
	}

	if (isMobile) {
		return (
			<SidebarMobile
				dir={dir}
				onOpenChange={setOpenMobile}
				open={openMobile}
				side={side}
			>
				{children}
			</SidebarMobile>
		);
	}

	// Floating and inset sidebars sit inside a padded frame, so their icon
	// rail is wider by that padding.
	const framed = variant === "floating" || variant === "inset";

	return (
		<div
			className="group peer hidden text-sidebar-foreground md:block"
			data-collapsible={state === "collapsed" ? collapsible : ""}
			data-side={side}
			data-slot="sidebar"
			data-state={state}
			data-variant={variant}
		>
			{/* This is what handles the sidebar gap on desktop */}
			<div
				className={cn(
					"relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-out motion-reduce:transition-none",
					"group-data-[collapsible=offcanvas]:w-0",
					"group-data-[side=right]:rotate-180",
					framed
						? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
						: "group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
				)}
				data-slot="sidebar-gap"
			/>
			<div
				className={cn(
					"fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[left,right,width] duration-200 ease-out motion-reduce:transition-none data-[side=right]:right-0 data-[side=left]:left-0 data-[side=right]:group-data-[collapsible=offcanvas]:right-[calc(var(--sidebar-width)*-1)] data-[side=left]:group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)] md:flex",
					// Adjust the padding for floating and inset variants.
					framed
						? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
						: "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l",
					className
				)}
				data-side={side}
				data-slot="sidebar-container"
				{...props}
			>
				<div
					className="flex size-full flex-col bg-sidebar group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:shadow-sm group-data-[variant=floating]:ring-1 group-data-[variant=floating]:ring-sidebar-border"
					data-sidebar="sidebar"
					data-slot="sidebar-inner"
				>
					{children}
				</div>
			</div>
		</div>
	);
}

/** Mounts the lazy drawer on first open; it then stays mounted. */
function SidebarMobile({
	children,
	dir,
	open,
	onOpenChange,
	side,
}: {
	children: React.ReactNode;
	dir?: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	side: "left" | "right";
}) {
	const [opened, setOpened] = React.useState(open);
	// Warm the drawer chunk once the page is idle so the first tap is not a
	// network round trip.
	React.useEffect(() => {
		const load = () => {
			import("../sidebar-mobile-sheet").catch(() => undefined);
		};
		if ("requestIdleCallback" in window) {
			const id = window.requestIdleCallback(load, { timeout: 3000 });
			return () => window.cancelIdleCallback(id);
		}
		const id = setTimeout(load, 1500);
		return () => clearTimeout(id);
	}, []);
	if (open && !opened) {
		setOpened(true);
	}
	if (!opened) {
		return null;
	}
	return (
		<React.Suspense fallback={null}>
			<SidebarMobileSheet
				dir={dir}
				onOpenChange={onOpenChange}
				open={open}
				side={side}
				width={SIDEBAR_WIDTH_MOBILE}
			>
				{children}
			</SidebarMobileSheet>
		</React.Suspense>
	);
}
