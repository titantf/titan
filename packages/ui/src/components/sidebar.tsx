"use client";

// Package entry `@hype/ui/components/sidebar`: the compound sidebar, built in
// ./sidebar/ (context, provider, panel, toggle, layout, group, menu, menu-sub).

export { useSidebar } from "./sidebar/context";
export {
	SidebarGroup,
	SidebarGroupAction,
	SidebarGroupContent,
	SidebarGroupLabel,
} from "./sidebar/group";
export {
	SidebarContent,
	SidebarFooter,
	SidebarHeader,
	SidebarInput,
	SidebarInset,
	SidebarSeparator,
} from "./sidebar/layout";
export {
	SidebarMenu,
	SidebarMenuAction,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSkeleton,
} from "./sidebar/menu";
export {
	SidebarMenuSub,
	SidebarMenuSubButton,
	SidebarMenuSubItem,
} from "./sidebar/menu-sub";
export { Sidebar } from "./sidebar/panel";
export { SidebarProvider } from "./sidebar/provider";
export { SidebarRail, SidebarTrigger } from "./sidebar/toggle";
