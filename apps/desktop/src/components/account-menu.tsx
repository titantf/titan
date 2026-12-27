import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "cn";
import {
	LogOutIcon,
	type LucideIcon,
	PaletteIcon,
	SlidersHorizontalIcon,
} from "lucide-react";
import { useState } from "react";

import { formatNumber } from "../lib/format";
import { setCustomising } from "../lib/nav-layout-store";
import { keys, useCommand } from "../lib/queries";
import { type Way, wayTo } from "../lib/setting-dates";
import { type NavItem, placeOfItem } from "../lib/sidebar-items";
import { openSitePage } from "../lib/site-pages";
import type { Account } from "../lib/types";
import { useNavPlaces } from "../lib/use-nav-places";
import { useNewSettings } from "../lib/use-new-settings";
import { BalanceTiles } from "./balance-tiles";
import { AuthorAvatar, authorOf } from "./chat-author";
import { LevelChip } from "./level-chip";
import { MyMarks } from "./my-marks";
import { CornerDot, WayMark } from "./new-setting";
import { ThemeMenuPill, ThemePill } from "./theme-choice";

// The website's account row and menu (apps/web/src/components/site/
// user-menu.tsx): rows with an icon tile, under a head card with the player,
// their level and their balances. A dropdown on a computer or tablet, a
// drawer from the bottom in a phone-wide window.
const MENU_ROW = "gap-2.5 rounded-lg px-1.5 py-1.5";
const MENU_TILE =
	"grid size-7 shrink-0 place-items-center rounded-md bg-foreground/[0.06] text-foreground/80 [&_svg]:size-4";
const SIGN_OUT_TILE =
	"grid size-7 shrink-0 place-items-center rounded-md bg-destructive/10 [&_svg]:size-4";
const SHEET_ROW =
	"flex h-12 w-full items-center gap-3 rounded-xl px-2 text-left font-medium text-sm outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.08] disabled:opacity-50";
const TRIGGER =
	"flex h-12 min-w-0 items-center gap-2.5 rounded-full py-1 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-foreground/[0.06]";
/** The row beside the bell, or the picture alone in the sidebar's rail (#736). */
const triggerClass = (rail: boolean) =>
	cn(TRIGGER, rail ? "size-12 justify-center" : "flex-1 pr-3 pl-1.5");

interface MenuPage {
	icon: LucideIcon;
	id: string;
	label: string;
	/** Under the row before it (#849). */
	nested?: boolean;
	open: () => void;
	/** Something in it is new (#2999). */
	way: Way | null;
}

function Face({ me, pages, rail }: Pick<MenuProps, "me" | "pages" | "rail">) {
	const fresh = pages.some((page) => page.way !== null);
	return (
		<>
			{/* The name is the visible label (axe label-content-name-mismatch);
			    the picture would only repeat it. */}
			<span aria-hidden="true" className="relative shrink-0">
				<AuthorAvatar author={authorOf(me)} className="size-9" />
				{fresh ? <CornerDot className="-top-0.5 -right-0.5" /> : null}
			</span>
			<span className={rail ? "sr-only" : "min-w-0 flex-1"}>
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="min-w-0 truncate font-bold text-sm leading-5">
						<span className="sr-only">Account menu for </span>
						{me.user.name}
						{fresh ? <span className="sr-only">, New inside</span> : null}
					</span>
					<MyMarks me={me} />
				</span>
				<span className="block truncate text-muted-foreground text-xs leading-4">
					Level {formatNumber(me.level)}
				</span>
			</span>
		</>
	);
}

function Head({ me }: { me: Account }) {
	return (
		<div className="rounded-xl bg-muted p-1.5">
			<div className="flex items-center gap-2.5 px-1 pt-1 pb-2">
				<AuthorAvatar author={authorOf(me)} className="size-11" />
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-1.5">
						<span className="truncate font-bold text-sm leading-5">
							{me.user.name}
						</span>
						<MyMarks me={me} />
					</div>
					<LevelChip className="mt-1" level={me.level} long />
				</div>
			</div>
			<BalanceTiles balances={me.balances} />
		</div>
	);
}

interface MenuProps {
	me: Account;
	pages: MenuPage[];
	rail: boolean;
	signingOut: boolean;
	signOut: () => void;
}

function AccountDropdown({ me, pages, rail, signingOut, signOut }: MenuProps) {
	return (
		<DropdownMenu modal={false}>
			<DropdownMenuTrigger className={triggerClass(rail)}>
				<Face me={me} pages={pages} rail={rail} />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-80 p-1.5" side="top">
				{/* A menu may only hold menu rows, so this is for the eye: the row
				    above says the name and level, the Account page the balances. */}
				<div aria-hidden="true">
					<Head me={me} />
				</div>
				<DropdownMenuSeparator className="mx-2 my-1 bg-transparent" />
				{pages.map((page) => (
					<DropdownMenuItem
						className={cn(MENU_ROW, page.nested && "pl-6")}
						key={page.id}
						onClick={page.open}
					>
						<span className={MENU_TILE}>
							<page.icon />
						</span>
						{page.label}
						<WayMark className="ml-auto" way={page.way} />
					</DropdownMenuItem>
				))}
				<div className={cn("flex items-center text-sm", MENU_ROW)}>
					<span aria-hidden="true" className={MENU_TILE}>
						<PaletteIcon />
					</span>
					<span aria-hidden="true" className="flex-1">
						Theme
					</span>
					<ThemeMenuPill />
				</div>
				<DropdownMenuSeparator className="mx-2 my-1 bg-transparent" />
				<DropdownMenuItem
					className={MENU_ROW}
					disabled={signingOut}
					onClick={signOut}
					variant="destructive"
				>
					<span className={SIGN_OUT_TILE}>
						<LogOutIcon />
					</span>
					Sign out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function AccountSheet({ me, pages, rail, signingOut, signOut }: MenuProps) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button
				aria-expanded={open}
				aria-haspopup="dialog"
				className={triggerClass(rail)}
				data-tip-side={rail ? "right" : undefined}
				onClick={() => setOpen(true)}
				title={rail ? me.user.name : undefined}
				type="button"
			>
				<Face me={me} pages={pages} rail={rail} />
			</button>
			<BottomSheet onOpenChange={setOpen} open={open} title="Account">
				<SheetBody className="px-3 pt-1 pb-4">
					<Head me={me} />
					<div className="mt-2">
						{pages.map((page) => (
							<button
								className={cn(SHEET_ROW, page.nested && "pl-8")}
								key={page.id}
								onClick={() => {
									setOpen(false);
									page.open();
								}}
								type="button"
							>
								<span className={MENU_TILE}>
									<page.icon />
								</span>
								{page.label}
								<WayMark className="ml-auto" way={page.way} />
							</button>
						))}
						<div className="flex h-12 items-center gap-3 px-2 font-medium text-sm">
							<span aria-hidden="true" className={MENU_TILE}>
								<PaletteIcon />
							</span>
							<span className="flex-1" id="account-sheet-theme">
								Theme
							</span>
							<ThemePill labelledBy="account-sheet-theme" />
						</div>
						<button
							className={cn(SHEET_ROW, "text-destructive")}
							disabled={signingOut}
							onClick={() => {
								setOpen(false);
								signOut();
							}}
							type="button"
						>
							<span className={SIGN_OUT_TILE}>
								<LogOutIcon />
							</span>
							Sign out
						</button>
					</div>
				</SheetBody>
			</BottomSheet>
		</>
	);
}

/**
 * Who is signed in, and the menu behind them: the pages the player keeps in it
 * (#849), then the row that arranges them.
 */
export function AccountMenu({
	current,
	me,
	onGo,
	rail = false,
}: {
	/** The address: `home`, `site/forum`. */
	current: string;
	me: Account;
	onGo: (id: string) => void;
	/** The picture alone, in the sidebar's rail. */
	rail?: boolean;
}) {
	const phone = useIsMobile();
	const signOut = useCommand("sign_out", [keys.account]);
	const fresh = useNewSettings();
	const pageOf = (item: NavItem, nested = false): MenuPage => ({
		icon: item.icon,
		id: item.id,
		label: item.label,
		nested,
		open: () => (item.site ? openSitePage(item.site) : onGo(placeOfItem(item))),
		// The pages under it are rows of their own here.
		way: wayTo({ ...item, children: [] }, fresh),
	});
	const pages: MenuPage[] = [
		...useNavPlaces(current)
			.rows("menu")
			.flatMap((item) => [
				pageOf(item),
				...(item.children ?? []).map((child) => pageOf(child, true)),
			]),
		{
			icon: SlidersHorizontalIcon,
			id: "customise",
			label: "Customise sidebar",
			open: () => setCustomising(true),
			way: null,
		},
	];
	const Menu = phone ? AccountSheet : AccountDropdown;
	return (
		<Menu
			me={me}
			pages={pages}
			rail={rail}
			signingOut={signOut.isPending}
			signOut={() => signOut.mutate(undefined)}
		/>
	);
}
