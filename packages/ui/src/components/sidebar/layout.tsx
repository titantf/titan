"use client";

import { Input } from "@hype/ui/components/input";
import { Separator } from "@hype/ui/components/separator";

import { sidebarSlot } from "./part";

// The static frame of the sidebar (header, scrolling content, footer) and the
// content column beside it. None of these read sidebar state.

/**
 * The content column next to the sidebar. A plain <div>: the app puts one
 * <main> inside it (after its top bar), so the banner is not nested in the
 * main landmark and a page has exactly one <main>.
 */
export const SidebarInset = sidebarSlot(
	"div",
	"inset",
	"relative flex w-full flex-1 flex-col bg-background md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2 md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-xl md:peer-data-[variant=inset]:shadow-sm",
	{ marked: false }
);

export const SidebarHeader = sidebarSlot(
	"div",
	"header",
	"flex flex-col gap-2 p-2"
);

export const SidebarFooter = sidebarSlot(
	"div",
	"footer",
	"flex flex-col gap-2 p-2"
);

export const SidebarContent = sidebarSlot(
	"div",
	"content",
	"no-scrollbar flex min-h-0 flex-1 flex-col gap-0 overflow-auto group-data-[collapsible=icon]:overflow-hidden"
);

export const SidebarInput = sidebarSlot(
	Input,
	"input",
	"h-8 w-full bg-background shadow-none"
);

export const SidebarSeparator = sidebarSlot(
	Separator,
	"separator",
	"mx-2 w-auto bg-sidebar-border"
);
