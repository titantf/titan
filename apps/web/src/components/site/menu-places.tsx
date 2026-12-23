"use client";

// What the player keeps in the account menu ("Explore" signed out), in their
// own order (#849): pages and submenus by default, and any row of the sidebar
// they moved here. A dropdown on a desktop, sections of the sheet on a phone.
import { opensNewTab } from "@hype/contracts/own-site";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import {
	DropdownMenuItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
} from "@hype/ui/components/dropdown-menu";
import { cn } from "@hype/ui/lib/utils";
import { ArrowUpRightIcon, ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";

import { LogoMark } from "@/components/site/logo";
import { submenuOf } from "@/config/nav-places";
import type { NavEntry } from "@/config/nav-types";
import { type NavRow, useNavPlaces } from "@/hooks/use-nav-places";
import { openNavHref } from "@/lib/open-nav-href";
import { IntentLink } from "./intent-link";
import { NavMark } from "./nav-mark";
import { NewBadge } from "./new-badge";

/** A small filled square that holds a menu row's icon. */
export const MENU_TILE =
	"grid size-7 shrink-0 place-items-center rounded-md bg-foreground/[0.06] text-foreground/80 [&_svg]:size-4";
/** Desktop menu rows: a little taller than the base item, room for the tile. */
export const MENU_ROW = "gap-2.5 rounded-lg px-1.5 py-1.5";
/** A row of the phone's sheet, a full thumb high. */
export const SHEET_ROW =
	"flex h-12 w-full items-center gap-3 rounded-xl px-2 text-left font-medium text-sm outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.08]";

const SHEET_PAGE =
	"flex h-11 items-center gap-3 rounded-xl px-3 text-sm outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.08] [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

function RowTile({ row }: { row: NavRow }) {
	const Icon = row.entry.icon;
	return (
		<span className={MENU_TILE}>
			{submenuOf(row.id)?.place === "titan" ? (
				<LogoMark className="size-4 text-current" small />
			) : (
				<Icon aria-hidden="true" />
			)}
		</span>
	);
}

/**
 * The end of a row: its counter (#1559) and the "New" badge, or the arrow of an
 * address elsewhere.
 */
function RowEnd({ entry }: { entry: NavEntry }) {
	if (!entry.external) {
		return (
			<>
				<NavMark className="ml-auto" page={entry} />
				{entry.newBadge ? (
					<NewBadge className="ml-auto" id={entry.newBadge} />
				) : null}
			</>
		);
	}
	return opensNewTab(entry.href) ? (
		<>
			<ArrowUpRightIcon aria-hidden="true" className="ml-auto" />
			<span className="sr-only">(opens in a new tab)</span>
		</>
	) : null;
}

/** Desktop: the rows, each submenu opening beside the dropdown. */
export function MenuPlaceItems() {
	const router = useRouter();
	const open = (entry: NavEntry) => () => {
		if (entry.external) {
			openNavHref(entry.href);
			return;
		}
		router.push(entry.href);
	};
	return useNavPlaces()
		.rows("menu")
		.map((row) => {
			const { entry, id, pages } = row;
			return pages ? (
				<DropdownMenuSub key={id}>
					<DropdownMenuSubTrigger className={MENU_ROW}>
						<RowTile row={row} />
						{entry.title}
						<NavMark className="ml-2" page={entry} />
					</DropdownMenuSubTrigger>
					<DropdownMenuSubContent
						className="max-h-[min(70vh,32rem)] w-56 overflow-y-auto p-1.5"
						sideOffset={6}
					>
						{pages.map((page) => (
							<DropdownMenuItem
								className="gap-2.5 rounded-lg px-2 py-1.5 [&_svg]:text-muted-foreground"
								key={page.href}
								onClick={open(page)}
							>
								<page.icon aria-hidden="true" />
								{page.title}
								<RowEnd entry={page} />
							</DropdownMenuItem>
						))}
					</DropdownMenuSubContent>
				</DropdownMenuSub>
			) : (
				<DropdownMenuItem className={MENU_ROW} key={id} onClick={open(entry)}>
					<RowTile row={row} />
					{entry.title}
					<RowEnd entry={entry} />
				</DropdownMenuItem>
			);
		});
}

/**
 * Phone: the same rows in the sheet, each submenu opening in place (no side
 * submenus on a small screen).
 */
export function MenuPlaceSections({
	onNavigate,
}: {
	/** Closes the sheet when a page is picked. */
	onNavigate: () => void;
}) {
	return useNavPlaces()
		.rows("menu")
		.map((row) => {
			const { entry, id, pages } = row;
			return pages ? (
				<Collapsible key={id}>
					<CollapsibleTrigger
						className={cn(
							SHEET_ROW,
							"group/section data-panel-open:bg-background/70 dark:data-panel-open:bg-background/40"
						)}
					>
						<RowTile row={row} />
						<span className="flex-1">{entry.title}</span>
						<NavMark page={entry} />
						<ChevronRightIcon
							aria-hidden="true"
							className="size-4 text-muted-foreground transition-transform group-data-panel-open/section:rotate-90"
						/>
					</CollapsibleTrigger>
					<CollapsibleContent>
						<ul className="flex flex-col py-1 pl-6">
							{pages.map((page) => (
								<li key={page.href}>
									<IntentLink
										className={SHEET_PAGE}
										href={page.href as Route}
										onClick={onNavigate}
									>
										<page.icon aria-hidden="true" />
										{page.title}
										<RowEnd entry={page} />
									</IntentLink>
								</li>
							))}
						</ul>
					</CollapsibleContent>
				</Collapsible>
			) : (
				<IntentLink
					className={cn(SHEET_ROW, "[&>svg]:mr-2 [&>svg]:size-4")}
					href={entry.href as Route}
					key={id}
					onClick={onNavigate}
				>
					<RowTile row={row} />
					{entry.title}
					<RowEnd entry={entry} />
				</IntentLink>
			);
		});
}
