"use client";

import { linkTargetProps, opensNewTab } from "@hype/contracts/own-site";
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
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useSidebar } from "@hype/ui/components/sidebar";
import { cn } from "@hype/ui/lib/utils";
import {
	ActivityIcon,
	ArrowUpRightIcon,
	AwardIcon,
	BadgePercentIcon,
	BookOpenIcon,
	BoxIcon,
	CalendarRangeIcon,
	ChartColumnIcon,
	ChevronRightIcon,
	CircleHelpIcon,
	CoinsIcon,
	CompassIcon,
	CreditCardIcon,
	CrownIcon,
	DatabaseIcon,
	DicesIcon,
	DownloadIcon,
	FileTextIcon,
	FlagIcon,
	FlaskConicalIcon,
	Gamepad2Icon,
	GavelIcon,
	GemIcon,
	GiftIcon,
	GlobeIcon,
	HandshakeIcon,
	HeartHandshakeIcon,
	HistoryIcon,
	LayersIcon,
	LifeBuoyIcon,
	Link2Icon,
	LockIcon,
	type LucideIcon,
	MapIcon,
	MessagesSquareIcon,
	MonitorSmartphoneIcon,
	NewspaperIcon,
	PackageIcon,
	PackageOpenIcon,
	PaintbrushIcon,
	PaletteIcon,
	ReceiptIcon,
	ScrollTextIcon,
	SearchIcon,
	SettingsIcon,
	ShieldCheckIcon,
	ShirtIcon,
	ShoppingBagIcon,
	ShoppingCartIcon,
	SlidersHorizontalIcon,
	SmileIcon,
	SproutIcon,
	StoreIcon,
	SwordsIcon,
	TargetIcon,
	TerminalIcon,
	TicketIcon,
	TicketsIcon,
	TrophyIcon,
	TypeIcon,
	UserCogIcon,
	UserPlusIcon,
	UsersIcon,
	VaultIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, type ReactNode, useState } from "react";

import { DOCS_URL } from "@/components/core/docs-link";
import { isNavVisible, type NavLink } from "@/config/nav";
import { accountMenus } from "@/config/site-links";
import { useFlags } from "@/hooks/use-flags";
import { openCustomise } from "@/hooks/use-nav-layout";
import { openNavHref } from "@/lib/open-nav-href";

import { LogoMark } from "./logo";
import { RAIL_MENU, useRailAnchor } from "./nav-row";
import { ThemePill, ThemeSubmenu } from "./theme-options";

export type MenuId = (typeof accountMenus)[number]["id"];
type Viewer = { role?: string | null } | null;

/** A small filled square that holds a menu row's icon. */
export const MENU_TILE =
	"grid size-7 shrink-0 place-items-center rounded-md bg-foreground/[0.06] text-foreground/80 [&_svg]:size-4";
/** Desktop menu rows: a little taller than the base item, room for the tile. */
export const MENU_ROW = "gap-2.5 rounded-lg px-1.5 py-1.5";

const MENU_ICONS: Record<MenuId, (props: { className?: string }) => ReactNode> =
	{
		account: UserCogIcon,
		community: MessagesSquareIcon,
		compete: ChartColumnIcon,
		help: LifeBuoyIcon,
		legal: ScrollTextIcon,
		shop: StoreIcon,
		titan: ({ className }) => (
			<LogoMark className={cn("size-4 text-current", className)} small />
		),
	};

const LINK_ICONS: Record<string, LucideIcon> = {
	"/apply": UserPlusIcon,
	"/arcade": Gamepad2Icon,
	"/arcade/breakthesafe": VaultIcon,
	"/arcade/chests": BoxIcon,
	"/arcade/coinflips": CoinsIcon,
	"/arcade/farm": SproutIcon,
	"/arcade/giveaways": GiftIcon,
	"/arcade/jackpot": DicesIcon,
	"/arcade/lottery": TicketsIcon,
	"/billing": CreditCardIcon,
	"/brand": PaletteIcon,
	"/cart": ShoppingCartIcon,
	"/challenges": SwordsIcon,
	"/challenges/law-modules": GavelIcon,
	"/chemistry": FlaskConicalIcon,
	"/collection": AwardIcon,
	"/commands": TerminalIcon,
	"/downloads": DownloadIcon,
	"/drops": PackageOpenIcon,
	"/emotes": SmileIcon,
	"/formatting": TypeIcon,
	"/forum": MessagesSquareIcon,
	"/gems": GemIcon,
	"/gems/history": HistoryIcon,
	"/gifts": GiftIcon,
	"/help": CircleHelpIcon,
	"/inventory": PackageIcon,
	"/inventory/cards": LayersIcon,
	"/inventory/search": SearchIcon,
	"/leaderboards": TrophyIcon,
	"/leaderboards/activity": ActivityIcon,
	"/leaderboards/arcade": Gamepad2Icon,
	"/leaderboards/countries": FlagIcon,
	"/leaderboards/dodgeball": TargetIcon,
	"/leaderboards/seasons": CalendarRangeIcon,
	"/servers/parties": UsersIcon,
	"/loadout": ShirtIcon,
	"/maps": MapIcon,
	"/market": StoreIcon,
	"/orders": ReceiptIcon,
	"/privacy": ShieldCheckIcon,
	"/profiles": UsersIcon,
	"/promotions": BadgePercentIcon,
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
	"/shop": ShoppingBagIcon,
	"/sponsorship": HeartHandshakeIcon,
	"/stats": ChartColumnIcon,
	"/startups": HandshakeIcon,
	"/support": LifeBuoyIcon,
	"/support/report": FlagIcon,
	"/terms": FileTextIcon,
	"/tickets": TicketIcon,
	"/updates": NewspaperIcon,
	"/worldmap": GlobeIcon,
	[DOCS_URL]: BookOpenIcon,
};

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
 * Desktop: the account menus (account, community, stats and world map,
 * market, help, titan, legal) as submenus of a dropdown. Only what this viewer may open shows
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
			<DropdownMenuSubContent
				className="max-h-[min(70vh,32rem)] w-56 overflow-y-auto p-1.5"
				sideOffset={6}
			>
				{menu.links.map((link) => (
					<DropdownMenuItem
						className="gap-2.5 rounded-lg px-2 py-1.5 [&_svg]:text-muted-foreground"
						key={link.href}
						onClick={() => {
							if (link.external) {
								openNavHref(link.href);
								return;
							}
							router.push(link.href as Route);
						}}
					>
						<LinkIcon link={link} />
						{link.title}
						{link.external && opensNewTab(link.href) ? (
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
		<div className="flex flex-col gap-0.5 rounded-2xl bg-muted/70 p-1">
			{menus.map((menu) => (
				<Collapsible key={menu.id}>
					<CollapsibleTrigger className="group/section flex h-12 w-full items-center gap-3 rounded-xl px-2 text-left font-medium text-sm outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring data-panel-open:bg-background/70 dark:data-panel-open:bg-background/40">
						<span className={MENU_TILE}>
							<MenuIcon id={menu.id} />
						</span>
						<span className="flex-1">{menu.title}</span>
						<ChevronRightIcon
							aria-hidden="true"
							className="size-4 text-muted-foreground transition-transform group-data-panel-open/section:rotate-90"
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
				{...linkTargetProps(link.href)}
			>
				<LinkIcon link={link} />
				{link.title}
				{opensNewTab(link.href) ? (
					<>
						<ArrowUpRightIcon aria-hidden="true" className="ml-auto" />
						<span className="sr-only">(opens in a new tab)</span>
					</>
				) : null}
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
 * Signed out there is no account menu, so every page off the rail (community,
 * leaderboards and maps, shop, inventory, arcade, help, titan, rules and
 * legal) opens from "Explore" under the theme switch, at the foot of the rail
 * (a dropdown with submenus) and in the phone drawer (a sheet with sections).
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
					<AccountSections onNavigate={() => setOpen(false)} viewer={null} />
					<div className="flex items-center justify-between gap-2 rounded-2xl bg-muted/70 p-2.5">
						<span className="font-medium text-sm">Theme</span>
						<ThemePill />
					</div>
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
				<AccountSubmenus viewer={null} />
				<DropdownMenuSeparator className="mx-2 my-1 bg-transparent" />
				<CustomiseRow />
				<ThemeSubmenu rowClassName={MENU_ROW} tileClassName={MENU_TILE} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
