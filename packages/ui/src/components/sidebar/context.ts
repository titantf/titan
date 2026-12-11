"use client";

import * as React from "react";

export type SidebarState = "expanded" | "collapsed";

export type SidebarContextProps = {
	state: SidebarState;
	open: boolean;
	setOpen: (open: boolean) => void;
	openMobile: boolean;
	setOpenMobile: (open: boolean) => void;
	isMobile: boolean;
	toggleSidebar: () => void;
};

export const SidebarContext = React.createContext<SidebarContextProps | null>(
	null
);

/**
 * Layout-only slice ({ isMobile, state }) for the many menu buttons, so
 * opening or closing the phone drawer (`openMobile`) does not re-render every
 * button in the nav (webperf-mobile-sidebar-inp).
 */
export const SidebarLayoutContext = React.createContext<{
	isMobile: boolean;
	state: SidebarState;
}>({ isMobile: false, state: "expanded" });

export function useSidebar() {
	const context = React.useContext(SidebarContext);
	if (!context) {
		throw new Error("useSidebar must be used within a SidebarProvider.");
	}

	return context;
}

/** The layout slice only; works outside a provider (expanded desktop). */
export function useSidebarLayout() {
	return React.useContext(SidebarLayoutContext);
}
