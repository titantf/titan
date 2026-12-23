"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useSidebar } from "@hype/ui/components/sidebar";
import { CompassIcon, SlidersHorizontalIcon } from "lucide-react";
import { type CSSProperties, useState } from "react";

import { RAIL_MENU, useRailAnchor } from "@/components/site/nav-row";
import { openCustomise } from "@/hooks/use-nav-layout";
import { DisplaySwitchItems, DisplaySwitchRows } from "./display-switches";
import { MenuFinePrint } from "./menu-fine-print";
import {
	MENU_ROW,
	MENU_TILE,
	MenuPlaceItems,
	MenuPlaceSections,
} from "./menu-places";
import { ThemePill, ThemeSnowRow, ThemeSubmenu } from "./theme-options";

/** Desktop: the menu row that turns the rail into its Customise mode. */
export function CustomiseRow() {
	return (
		<DropdownMenuItem className={MENU_ROW} onClick={() => openCustomise()}>
			<span className={MENU_TILE}>
				<SlidersHorizontalIcon aria-hidden="true" />
			</span>
			Customise sidebar
		</DropdownMenuItem>
	);
}

/**
 * Signed out there is no account menu, so every page off the rail (Studio,
 * help, titan, rules and legal, or what the visitor keeps there:
 * menu-places.tsx) opens from "Explore" at the foot of the rail
 * (a dropdown with submenus) and in the phone drawer (a sheet with sections).
 * Both end with the build and the owner line (menu-fine-print.tsx, #1054).
 */
export function HelpMenu({ style }: { style?: CSSProperties }) {
	const { isMobile } = useSidebar();
	const [open, setOpen] = useState(false);
	const rail = useRailAnchor<HTMLButtonElement>();
	// Laid out like the rail's account row: the icon in the rail's 3rem box,
	// the words fading in beside it when the rail opens (always on in the drawer).
	const trigger = (
		<Button
			aria-label="Explore"
			className="h-12 w-full justify-start gap-0 rounded-full p-0 font-normal text-muted-foreground hover:text-foreground"
			data-rail-menu={isMobile ? undefined : ""}
			ref={isMobile ? undefined : rail.ref}
			variant="ghost"
		/>
	);
	const face = (
		<>
			<span className="grid size-12 shrink-0 place-items-center">
				<CompassIcon className="size-5" />
			</span>
			<span className="rail-label text-sm" style={style}>
				Explore
			</span>
		</>
	);
	if (isMobile) {
		return (
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogTrigger render={trigger}>{face}</DialogTrigger>
				<DialogContent className="gap-3 px-3 pt-5" showCloseButton={false}>
					<DialogTitle className="px-2 font-bold text-lg">Explore</DialogTitle>
					<div className="flex flex-col gap-0.5 rounded-2xl bg-muted/70 p-1 empty:hidden">
						<MenuPlaceSections onNavigate={() => setOpen(false)} />
					</div>
					<div className="flex flex-col gap-2.5 rounded-2xl bg-muted/70 p-2.5">
						<div className="flex items-center justify-between gap-2">
							<span className="font-medium text-sm">Theme</span>
							<ThemePill />
						</div>
						<ThemeSnowRow />
						<DisplaySwitchRows />
					</div>
					<MenuFinePrint className="px-1 pt-1" />
				</DialogContent>
			</Dialog>
		);
	}
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={trigger}>{face}</DropdownMenuTrigger>
			<DropdownMenuContent
				{...RAIL_MENU}
				anchor={rail.anchor}
				className="w-64 p-1.5"
			>
				<MenuPlaceItems />
				<DropdownMenuSeparator className="mx-2 my-1 bg-transparent" />
				<CustomiseRow />
				<ThemeSubmenu rowClassName={MENU_ROW} tileClassName={MENU_TILE} />
				<DisplaySwitchItems rowClassName={MENU_ROW} tileClassName={MENU_TILE} />
				<DropdownMenuSeparator className="mx-2 my-1 bg-transparent" />
				<MenuFinePrint className="px-1.5 pt-0.5 pb-1.5" />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
