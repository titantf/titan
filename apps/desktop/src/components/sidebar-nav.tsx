/**
 * The sidebar's page list (issue #569): in the player's order with hidden
 * items left out, and a right-click menu per item (Hide, Move up, Move down,
 * Customise sidebar). Customise mode itself is sidebar-customise.tsx.
 * Rows the player put under another one (#849) show under it while it or one
 * of them is open, or while its arrow at the end of the row keeps them open
 * (#1545); they move and hide with it.
 *
 * The rows are titan.tf's rail rows (#1137): the same shape, icons, pill and
 * bold current section, drawn from the website's own pieces
 * (packages/site/src/components/site/nav-row.tsx and apps/web/src/rail.css),
 * with the launcher's own list (#1672). The list sits in the middle of the column, as on the site. Account and
 * Settings are in the account menu below, until the player moves them here
 * (#849). The spacing is the open
 * rail's (apps/web/src/rail.css, app-sidebar.tsx, nav-list.tsx): 1rem from
 * the window edge (`--rail-pad`), 3rem rows 2px apart (`space-y-0.5`).
 * The sidebar is always open, so `--rail-open` is 1; the narrow window's rail
 * of icons (#736) is the closed rail, its names in tooltips.
 */
import {
	countWords,
	FOCUS,
	ICON_BOX,
	PageDot,
	pageTone,
	RowCount,
	RowIcon,
	rowClass,
} from "@hype/site/components/site/nav-row";
import type { Mark } from "@hype/site/lib/nav-marks";
import { Kbd } from "@hype/ui/components/kbd";
import { cn } from "cn";
import { ChevronRightIcon, SearchIcon } from "lucide-react";
import {
	type CSSProperties,
	type KeyboardEventHandler,
	type MouseEventHandler,
	useState,
} from "react";

import { navMenuItems } from "../lib/element-menus";
import {
	saveNavLayout,
	setCustomising,
	useCustomising,
	useNavLayout,
} from "../lib/nav-layout-store";
import { hideItem, stepItem } from "../lib/nav-places";
import { wayTo } from "../lib/setting-dates";
import { activeNav, type NavItem, placeOfItem } from "../lib/sidebar-items";
import { openSitePage } from "../lib/site-pages";
import { isSearch, openSearch, SEARCH_KEYS } from "../lib/site-search";
import { useNavMarks } from "../lib/use-nav-marks";
import { useNavPlaces } from "../lib/use-nav-places";
import { useNewSettings } from "../lib/use-new-settings";
import { menuKeys, useContextMenu } from "./context-menu";
import { CornerDot, RowNew } from "./new-setting";
import { SidebarCustomise } from "./sidebar-customise";

const OPEN = { "--rail-open": 1 } as CSSProperties;
const CLOSED = { "--rail-open": 0 } as CSSProperties;

/**
 * The site's rows are 3rem tall at 19px, as at the default 760px window. With
 * names showing, a window under 720px tightens them to 2.5rem so the whole
 * list still fits above PLAY, and the sidebar's narrow end (under 14.5rem)
 * takes 16px words so every name stays whole.
 */
const FIT =
	"[@media(max-height:45rem)]:h-10 @max-[14.5rem]:pr-3 @max-[14.5rem]:text-base";

/**
 * The narrow window's rail: the icon's 3rem circle (rows stay 3rem tall, so
 * the hover shape is round), the name a tooltip.
 */
const ICON_ONLY = "pr-0";

/**
 * A row that ends in the site's arrow leaves room for it; less of it at the
 * sidebar's narrow end, where `FIT` has set its own.
 */
const GROUP = "rail-row-group @max-[14.5rem]:pr-7";

/** A row under a main one: the site's dot, a step down from the list. */
function ChildRow({
	item,
	lit,
	mark,
	onGo,
	rail,
}: {
	item: NavItem;
	lit: boolean;
	mark: Mark;
	onGo: () => void;
	rail: boolean;
}) {
	const way = wayTo(item, useNewSettings());
	return (
		<li>
			<button
				aria-current={lit ? "page" : undefined}
				className={cn(
					"rail-row h-8 text-sm transition-colors",
					FOCUS,
					rail ? ICON_ONLY : "@max-[14.5rem]:pr-3",
					pageTone(lit)
				)}
				data-tip-side={rail ? "right" : undefined}
				onClick={onGo}
				title={rail ? item.label : undefined}
				type="button"
			>
				<span className={ICON_BOX}>
					<PageDot nested={false} open={lit} />
				</span>
				<span className={rail ? "sr-only" : "rail-label min-w-0 truncate"}>
					{item.label}
				</span>
				{/* The rail of icons has the sum on the icon above. */}
				{rail ? null : <RowCount {...mark} className="ml-2" />}
				<RowNew rail={rail} way={way} />
			</button>
		</li>
	);
}

/**
 * titan.tf's search (#819), above the list as on the site: not one of the
 * player's own rows, so it can't be moved or hidden.
 */
function SearchRow({ lit, rail }: { lit: boolean; rail: boolean }) {
	return (
		<button
			aria-current={lit ? "page" : undefined}
			aria-keyshortcuts={SEARCH_KEYS.aria}
			className={cn(
				rowClass("rail"),
				rail ? ICON_ONLY : FIT,
				lit && "font-bold"
			)}
			data-active={lit || undefined}
			data-tip-side={rail ? "right" : undefined}
			onClick={openSearch}
			title={rail ? `Search (${SEARCH_KEYS.label})` : undefined}
			type="button"
		>
			<span className={ICON_BOX}>
				<RowIcon active={lit} icon={SearchIcon} />
			</span>
			<span className={rail ? "sr-only" : "rail-label min-w-0 truncate"}>
				Search
			</span>
			{rail ? null : (
				<Kbd className="ml-3 @max-[14.5rem]:hidden">{SEARCH_KEYS.label}</Kbd>
			)}
		</button>
	);
}

/** The way to a new setting, beside a counter that says there is something. */
function useWayBeside(item: NavItem, counter: string | null | undefined) {
	const way = wayTo(item, useNewSettings());
	return counter && way === "inside" ? null : way;
}

/** A row of the list, with the pages under it while they show. */
function NavRow({
	child: lit,
	current,
	isOpen,
	markOf,
	nav,
	onContextMenu,
	onGo,
	onKeyDown,
	rail,
}: {
	/** The open page under this row, if any. */
	child: string | null;
	current: string;
	/** The row's page, or one under it, is open. */
	isOpen: boolean;
	/** What is new on titan.tf behind a row (#1559). */
	markOf: (item: NavItem) => Mark;
	nav: NavItem;
	onContextMenu: MouseEventHandler;
	onGo: (item: NavItem) => void;
	onKeyDown: KeyboardEventHandler;
	rail: boolean;
}) {
	// As on titan.tf (nav-children.tsx): the open page's list shows until the
	// arrow opens or shuts it, and another page starts from its own again.
	const [toggled, setToggled] = useState<{ at: string; open: boolean } | null>(
		null
	);
	const arrow = nav.children !== undefined && !rail;
	const mark = markOf(nav);
	const words = countWords(mark.count, mark.claim);
	const way = useWayBeside(nav, words);
	const expanded = arrow && toggled?.at === current ? toggled.open : isOpen;
	return (
		<li>
			<div className="relative w-fit max-w-full">
				<button
					aria-current={isOpen && !lit ? "page" : undefined}
					className={cn(
						rowClass("rail"),
						rail ? ICON_ONLY : FIT,
						arrow && GROUP,
						isOpen && "font-bold"
					)}
					data-active={isOpen || undefined}
					data-tip-side={rail ? "right" : undefined}
					onClick={() => onGo(nav)}
					onContextMenu={onContextMenu}
					onKeyDown={onKeyDown}
					title={rail ? nav.label : undefined}
					type="button"
				>
					<span className={ICON_BOX}>
						<RowIcon
							active={isOpen}
							badge={mark.count}
							claim={mark.claim}
							icon={nav.icon}
							mark={
								rail && way && !words ? (
									<CornerDot className="-top-1 -right-1.5" />
								) : undefined
							}
						/>
					</span>
					<span className={rail ? "sr-only" : "rail-label min-w-0 truncate"}>
						{nav.label}
					</span>
					{words ? <span className="sr-only">, {words}</span> : null}
					<RowNew rail={rail} way={way} />
				</button>
				{arrow ? (
					<button
						aria-expanded={expanded}
						aria-label={`${nav.label} pages`}
						className={cn("rail-chevron", FOCUS)}
						onClick={() => setToggled({ at: current, open: !expanded })}
						onContextMenu={onContextMenu}
						type="button"
					>
						<ChevronRightIcon
							aria-hidden="true"
							className={cn(
								"size-4 transition-transform duration-200",
								expanded && "rotate-90"
							)}
							strokeWidth={2}
						/>
					</button>
				) : null}
			</div>
			{expanded && nav.children ? (
				<ul className="pb-1.5">
					{nav.children.map((child) => (
						<ChildRow
							item={child}
							key={child.id}
							lit={lit === child.id}
							mark={markOf(child)}
							onGo={() => onGo(child)}
							rail={rail}
						/>
					))}
				</ul>
			) : null}
		</li>
	);
}

export function SidebarNav({
	current,
	onGo,
	rail = false,
}: {
	/** The address: `home`, `chat`, `site/studio/film`. */
	current: string;
	onGo: (id: string) => void;
	/** Icons only (a narrow window, #736): the name is the tooltip. */
	rail?: boolean;
}) {
	const layout = useNavLayout();
	const customising = useCustomising();
	const menuFor = useContextMenu();
	const places = useNavPlaces(current);
	const markOf = useNavMarks();
	if (customising) {
		return <SidebarCustomise current={current} />;
	}

	const shown = places.rows("main");
	const active = activeNav(shown, current);
	const save = (next: typeof layout) => {
		if (next && next !== layout) {
			saveNavLayout(next);
		}
	};
	const go = (item: NavItem) =>
		item.site ? openSitePage(item.site) : onGo(placeOfItem(item));

	return (
		<nav
			aria-label="Pages"
			className={cn(
				"flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden",
				// The rail's 1rem from the window edge; the narrow window's 72px
				// rail centres its 3rem icons.
				rail ? "px-3" : "px-4"
			)}
			style={rail ? CLOSED : OPEN}
		>
			{/* In the middle of the column, as on titan.tf; `my-auto` (not
			    justify-center) keeps the top reachable when a short window
			    makes the list scroll. */}
			<ul
				className={cn("my-auto flex flex-col gap-0.5", rail && "items-center")}
			>
				<li>
					<SearchRow lit={isSearch(current)} rail={rail} />
				</li>
				{shown.map((nav, at) => {
					const menuItems = () =>
						navMenuItems(
							{ at, count: shown.length, locked: places.locked.has(nav.id) },
							{
								customise: () => setCustomising(true),
								hide: () => save(hideItem(layout, places, nav.id, true)),
								move: (delta) => save(stepItem(layout, places, nav.id, delta)),
							}
						);
					const isOpen = active.top === nav.id;
					return (
						<NavRow
							child={isOpen ? active.child : null}
							current={current}
							isOpen={isOpen}
							key={nav.id}
							markOf={markOf}
							nav={nav}
							onContextMenu={menuFor(menuItems, nav.label)}
							onGo={go}
							onKeyDown={menuKeys(menuItems)}
							rail={rail}
						/>
					);
				})}
			</ul>
		</nav>
	);
}
