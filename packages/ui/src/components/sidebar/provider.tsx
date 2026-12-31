"use client";

import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "cn";
import * as React from "react";

import {
	SidebarContext,
	type SidebarContextProps,
	SidebarLayoutContext,
} from "./context";

// The site shell imports the provider and the hook from here, not from the
// `@hype/ui/components/sidebar` entry, which carries every sidebar part.
export { useSidebar } from "./context";

const SIDEBAR_COOKIE_NAME = "sidebar_state";
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const SIDEBAR_WIDTH = "16rem";
const SIDEBAR_WIDTH_ICON = "3rem";
const SIDEBAR_KEYBOARD_SHORTCUT = "b";

/** Ctrl/Cmd+B in a field or a rich text editor means bold, not the sidebar. */
function isTyping(target: EventTarget | null) {
	if (!(target instanceof HTMLElement)) {
		return false;
	}
	return (
		target.isContentEditable ||
		target.closest("input, textarea, select, [contenteditable]") !== null
	);
}

/**
 * Owns the sidebar's open state (desktop rail and phone drawer), keeps it in a
 * cookie, binds Ctrl/Cmd+B, and sets the width variables for the layout.
 * `cookieName` keeps a second shell's choice apart (the admin console).
 */
export function SidebarProvider({
	cookieName = SIDEBAR_COOKIE_NAME,
	defaultOpen = true,
	open: openProp,
	onOpenChange: setOpenProp,
	className,
	style,
	children,
	...props
}: React.ComponentProps<"div"> & {
	cookieName?: string;
	defaultOpen?: boolean;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	const isMobile = useIsMobile();
	const [openMobile, setOpenMobile] = React.useState(false);

	// This is the internal state of the sidebar.
	// We use openProp and setOpenProp for control from outside the component.
	const [_open, _setOpen] = React.useState(defaultOpen);
	const open = openProp ?? _open;
	const setOpen = React.useCallback(
		(value: boolean | ((value: boolean) => boolean)) => {
			const openState = typeof value === "function" ? value(open) : value;
			if (setOpenProp) {
				setOpenProp(openState);
			} else {
				_setOpen(openState);
			}

			// This sets the cookie to keep the sidebar state.
			document.cookie = `${cookieName}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
		},
		[setOpenProp, open, cookieName]
	);

	// Helper to toggle the sidebar.
	const toggleSidebar = React.useCallback(
		() =>
			isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open),
		[isMobile, setOpen, setOpenMobile]
	);

	// Adds a keyboard shortcut to toggle the sidebar.
	React.useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (
				// A browser that fills a field in sends a keydown without a key.
				event.key?.toLowerCase() === SIDEBAR_KEYBOARD_SHORTCUT &&
				(event.metaKey || event.ctrlKey) &&
				!(event.altKey || event.shiftKey) &&
				!event.defaultPrevented &&
				!isTyping(event.target)
			) {
				event.preventDefault();
				toggleSidebar();
			}
		};

		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [toggleSidebar]);

	// We add a state so that we can do data-state="expanded" or "collapsed".
	// This makes it easier to style the sidebar with Tailwind classes.
	const state = open ? "expanded" : "collapsed";

	const contextValue = React.useMemo<SidebarContextProps>(
		() => ({
			isMobile,
			open,
			openMobile,
			setOpen,
			setOpenMobile,
			state,
			toggleSidebar,
		}),
		[state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar]
	);

	const layoutValue = React.useMemo(
		() => ({ isMobile, state }) as const,
		[isMobile, state]
	);

	return (
		<SidebarContext.Provider value={contextValue}>
			<SidebarLayoutContext.Provider value={layoutValue}>
				<div
					className={cn(
						"group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar",
						className
					)}
					data-slot="sidebar-wrapper"
					style={
						{
							"--sidebar-width": SIDEBAR_WIDTH,
							"--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
							...style,
						} as React.CSSProperties
					}
					{...props}
				>
					{children}
				</div>
			</SidebarLayoutContext.Provider>
		</SidebarContext.Provider>
	);
}
