"use client";

import { Button } from "@hype/ui/components/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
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
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useSidebar } from "@hype/ui/components/sidebar";
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	ArrowUpRightIcon,
	BookOpenIcon,
	ChevronRightIcon,
	CircleHelpIcon,
	CreditCardIcon,
	CrownIcon,
	DatabaseIcon,
	DownloadIcon,
	FileTextIcon,
	FlagIcon,
	Gamepad2Icon,
	GiftIcon,
	HandshakeIcon,
	HeartHandshakeIcon,
	LifeBuoyIcon,
	Link2Icon,
	LockIcon,
	MonitorSmartphoneIcon,
	PaintbrushIcon,
	PaletteIcon,
	ScrollTextIcon,
	SettingsIcon,
	ShieldCheckIcon,
	TerminalIcon,
	TicketIcon,
	TypeIcon,
	UserCogIcon,
	UserPlusIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { useState } from "react";

import { DOCS_URL } from "@/components/core/docs-link";
import type { NavLink } from "@/config/nav";
import { isNavVisible } from "@/config/nav";
import { accountMenus } from "@/config/site-links";
import { useFlags } from "@/hooks/use-flags";

import { LogoMark } from "./logo";

export type MenuId = (typeof accountMenus)[number]["id"];
type Viewer = { role?: string | null } | null;

/** A small filled square that holds a menu row's icon. */
export const MENU_TILE =
	"grid size-7 shrink-0 place-items-center rounded-md bg-foreground/[0.06] text-foreground/80 [&_svg]:size-4";
/**
 * Phone sheets: the handle gets the sheet's own fill across its width and up
 * to the sheet's top edge (sticky stops at the padding, so it is pinned 8px
 * higher and its shadow fills the rest), so rows that scroll up pass under
 * it instead of showing through. The handle does not move while scrolling.
 */
export const SHEET_GRIP_FILL =
	"[&>.drawer-grip]:-top-2 [&>.drawer-grip]:w-full [&>.drawer-grip]:bg-popover [&>.drawer-grip]:shadow-[0_-0.75rem_0_var(--popover)]";
/** Desktop menu rows: a little taller than the base item, room for the tile. */
export const MENU_ROW = "gap-2.5 rounded-lg px-1.5 py-1.5";

const MENU_ICONS: Record<MenuId, (props: { className?: string }) => ReactNode> =
	{
		account: UserCogIcon,
		help: LifeBuoyIcon,
		legal: ScrollTextIcon,
		titan: ({ className }) => (
			<LogoMark className={cn("size-4 text-current", className)} small />
		),
	};

const LINK_ICONS: Record<string, LucideIcon> = {
	"/apply": UserPlusIcon,
	"/billing": CreditCardIcon,
	"/brand": PaletteIcon,
	"/commands": TerminalIcon,
	"/downloads": DownloadIcon,
	"/formatting": TypeIcon,
	"/help": CircleHelpIcon,
	"/privacy": ShieldCheckIcon,
	"/referrals": GiftIcon,
	"/rules": ScrollTextIcon,
	"/settings/connections": Link2Icon,
	"/settings/customization": PaintbrushIcon,
	"/settings/data": DatabaseIcon,
	"/settings/game": Gamepad2Icon,
	"/settings/general": SettingsIcon,
	"/settings/plus": CrownIcon,
	"/settings/privacy": LockIcon,
	"/settings/sessions": MonitorSmartphoneIcon,
	"/sponsorship": HeartHandshakeIcon,
	"/startups": HandshakeIcon,
	"/support": LifeBuoyIcon,
	"/support/report": FlagIcon,
	"/terms": FileTextIcon,
	"/tickets": TicketIcon,
	[DOCS_URL]: BookOpenIcon,
};

/** The menus this viewer gets, each with only the links they may open. */
export function useAccountMenus(viewer: Viewer, only?: readonly MenuId[]) {
	const flags = useFlags();
	return accountMenus
		.filter((menu) => !only || only.includes(menu.id))
		.map((menu) => ({
			...menu,
			links: menu.links.filter((link) => isNavVisible(link, viewer, flags)),
		}))
		.filter((menu) => menu.links.length > 0);
}

export function MenuIcon({ id }: { id: MenuId }) {
	const Icon = MENU_ICONS[id];
	return <Icon />;
}

function LinkIcon({ link }: { link: NavLink }) {
	const Icon = LINK_ICONS[link.href] ?? ChevronRightIcon;
	return <Icon aria-hidden="true" />;
}

/**
 * Desktop: Account and settings, Help and support, More from titan, Rules
 * and legal as submenus of a dropdown. Only what this viewer may open shows
 * (signed-in pages, feature flags and held-off sections, as in the rail), and
 * a submenu with nothing left is not shown at all.
 */
export function AccountSubmenus({
	only,
	viewer,
}: {
	/** Just these submenus, in catalog order (all by default). */
	only?: readonly MenuId[];
	viewer: Viewer;
}) {
	const router = useRouter();
	const menus = useAccountMenus(viewer, only);
	return menus.map((menu) => (
		<DropdownMenuSub key={menu.id}>
			<DropdownMenuSubTrigger className={MENU_ROW}>
				<span className={MENU_TILE}>
					<MenuIcon id={menu.id} />
				</span>
				{menu.title}
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className="w-56 p-1.5" sideOffset={6}>
				{menu.links.map((link) => (
					<DropdownMenuItem
						className="[&_svg]:text-muted-foreground gap-2.5 rounded-lg px-2 py-1.5"
						key={link.href}
						onClick={() => {
							if (link.external) {
								window.open(link.href, "_blank", "noopener");
								return;
							}
							router.push(link.href as Route);
						}}
					>
						<LinkIcon link={link} />
						{link.title}
						{link.external ? (
							<>
								<ArrowUpRightIcon aria-hidden="true" className="ml-auto" />
								<span className="sr-only">(opens in a new tab)</span>
							</>
						) : null}
					</DropdownMenuItem>
				))}
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	));
}

/**
 * Phone: the same menus as sections of the account sheet, each opening in
 * place (no side submenus on a small screen). Rows are a full thumb high.
 */
export function AccountSections({
	onNavigate,
	only,
	viewer,
}: {
	/** Closes the sheet when a page is picked. */
	onNavigate: () => void;
	only?: readonly MenuId[];
	viewer: Viewer;
}) {
	const menus = useAccountMenus(viewer, only);
	return (
		<div className="bg-muted/70 flex flex-col gap-0.5 rounded-2xl p-1">
			{menus.map((menu) => (
				<Collapsible key={menu.id}>
					<CollapsibleTrigger className="group/section hover:bg-foreground/[0.05] focus-visible:ring-ring data-panel-open:bg-background/70 dark:data-panel-open:bg-background/40 flex h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium outline-none focus-visible:ring-2">
						<span className={MENU_TILE}>
							<MenuIcon id={menu.id} />
						</span>
						<span className="flex-1">{menu.title}</span>
						<ChevronRightIcon
							aria-hidden="true"
							className="text-muted-foreground size-4 transition-transform group-data-panel-open/section:rotate-90"
						/>
					</CollapsibleTrigger>
					<CollapsibleContent>
						<ul className="flex flex-col py-1 pl-6">
							{menu.links.map((link) => (
								<li key={link.href}>
									<SheetLink link={link} onNavigate={onNavigate} />
								</li>
							))}
						</ul>
					</CollapsibleContent>
				</Collapsible>
			))}
		</div>
	);
}

const SHEET_LINK =
	"flex h-11 items-center gap-3 rounded-xl px-3 text-sm outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.08] [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

function SheetLink({
	link,
	onNavigate,
}: {
	link: NavLink;
	onNavigate: () => void;
}) {
	if (link.external) {
		return (
			<a
				className={SHEET_LINK}
				href={link.href}
				onClick={onNavigate}
				rel="noopener"
				target="_blank"
			>
				<LinkIcon link={link} />
				{link.title}
				<ArrowUpRightIcon aria-hidden="true" className="ml-auto" />
				<span className="sr-only">(opens in a new tab)</span>
			</a>
		);
	}
	return (
		<Link className={SHEET_LINK} href={link.href as Route} onClick={onNavigate}>
			<LinkIcon link={link} />
			{link.title}
		</Link>
	);
}

/**
 * Signed out there is no account menu, so help, titan, rules and legal open
 * from this row under the theme switch, at the foot of the rail (a dropdown
 * with submenus) and in the phone drawer (a sheet with sections).
 */
export function HelpMenu({ style }: { style?: CSSProperties }) {
	const { isMobile } = useSidebar();
	const [open, setOpen] = useState(false);
	// Laid out like the rail's account row: the icon in the rail's 3rem box,
	// the words fading in beside it when the rail opens (always on in the drawer).
	const trigger = (
		<Button
			aria-label="Help and more"
			className="text-muted-foreground hover:text-foreground h-12 w-full justify-start gap-0 rounded-full p-0 font-normal"
			variant="ghost"
		/>
	);
	const face = (
		<>
			<span className="grid size-12 shrink-0 place-items-center">
				<CircleHelpIcon className="size-5" />
			</span>
			<span className="rail-label text-sm" style={style}>
				Help and more
			</span>
		</>
	);
	if (isMobile) {
		return (
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogTrigger render={trigger}>{face}</DialogTrigger>
				<DialogContent
					className={cn("gap-3 px-3 pt-5", SHEET_GRIP_FILL)}
					showCloseButton={false}
				>
					<DialogTitle className="px-2 text-lg font-bold">
						Help and more
					</DialogTitle>
					<AccountSections onNavigate={() => setOpen(false)} viewer={null} />
				</DialogContent>
			</Dialog>
		);
	}
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={trigger}>{face}</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-64 p-1.5" side="top">
				<AccountSubmenus viewer={null} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
