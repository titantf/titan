"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	ChevronDownIcon,
	CircleEllipsisIcon,
	HouseIcon,
	SearchIcon,
	SlidersHorizontalIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";

import {
	FOCUS,
	ICON_BOX,
	label,
	type Mode,
	order,
	QuietCount,
	RowIcon,
} from "@/components/site/nav-row";
import {
	isActivePath,
	isInSection,
	isNavVisible,
	isOpenHref,
	moreNavGroups,
	type NavEntry,
} from "@/config/nav";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { openCustomise } from "@/hooks/use-nav-layout";
import { useNavMarks, visiblePages } from "@/hooks/use-nav-marks";
import { useNavPlaces } from "@/hooks/use-nav-places";
import { useNavTitles } from "@/i18n/nav-titles";
import { useI18n, useT } from "@/i18n/provider";
import { NO_MARK } from "@/lib/nav-marks";
import { viewerOf } from "@/lib/staff-role";

import { CommandMenu } from "./command-menu";
import { FestiveNav, useOnFestiveRow } from "./festive-nav";
import { IntentLink } from "./intent-link";
import { Children, useSection } from "./nav-children";
import { DrillButton, type DrillLevel, DrillRow, DrillStep } from "./nav-drill";
import { NavFlyout } from "./nav-flyout";
import { openTrail } from "./nav-flyout-model";
import { flyoutMark } from "./nav-mark";
import {
	linkClassFor,
	newWord,
	OutsideRow,
	RowGlyph,
	rowClassFor,
	SpokenCount,
} from "./nav-row-parts";
import { OpenQueryWatch, useOpenQuery } from "./open-query";

function Row({
	head = true,
	index,
	item,
	mode,
	onDrill,
	onNavigate,
	pathname,
	small = false,
	viewer,
}: {
	/** Off for a submenu of the account menu: it has no page of its own. */
	head?: boolean;
	index: number;
	item: NavEntry;
	mode: Mode;
	/** The phone drawer: step into the row's pages. */
	onDrill?: (level: DrillLevel) => void;
	onNavigate?: () => void;
	pathname: string;
	small?: boolean;
	viewer: { role?: string | null } | null;
}) {
	const section = useSection(pathname);
	const flags = useFlags();
	const search = useOpenQuery();
	const onFestiveRow = useOnFestiveRow(pathname);
	// What is new or to claim behind the row and its pages (#1559, #226).
	const mark = useNavMarks()([item]);
	const rail = mode === "rail";
	const rowClass = rowClassFor(mode, small);
	const icon = (active: boolean) => (
		<RowGlyph
			active={active}
			item={item}
			mark={mark}
			rail={rail}
			small={small}
		/>
	);
	if (item.external) {
		return (
			<OutsideRow
				className={rowClass}
				icon={icon(false)}
				index={index}
				item={item}
				mode={mode}
				onNavigate={onNavigate}
			/>
		);
	}
	// Palette-only pages (#1334) stay out of the rail and the drawer.
	const children = visiblePages(item.children ?? [], viewer, flags);
	const inSection = !onFestiveRow && isInSection(item, pathname, viewer, flags);
	const exact = head && pathname === item.href;
	// A row with pages under it (#893): in the rail a tree under it, open on
	// the open page's trail while the rail stands open (#6241), and flyouts
	// while it is shut; in the phone drawer a chevron that steps into them.
	const pages = children.length > 0;
	const link = (
		<IntentLink
			aria-current={exact ? "page" : undefined}
			className={cn(rowClass, linkClassFor(rail, inSection, pages))}
			data-active={inSection || undefined}
			href={item.href}
			onClick={onNavigate}
			style={rail ? order(index) : undefined}
			// A marked row says why in the mark's own tip.
			title={mark.why ? undefined : item.title}
		>
			{icon(inSection)}
			<span className={label(mode)}>{item.title}</span>
			<QuietCount rail={rail} {...mark} />
			<SpokenCount {...mark} />
			{newWord(item, mark, rail, head)}
		</IntentLink>
	);
	if (!head && onDrill) {
		return (
			<li>
				<DrillRow
					className={cn(rowClass, inSection && "bg-muted font-bold")}
					onClick={() =>
						onDrill({
							head,
							href: item.href,
							items: children,
							title: item.title,
						})
					}
					title={item.title}
				>
					{icon(inSection)}
					<span className={label(mode)}>{item.title}</span>
					{newWord(item, mark, rail, head)}
				</DrillRow>
			</li>
		);
	}
	if (!(pages && rail)) {
		return (
			<li className="relative">
				{link}
				{pages && onDrill ? (
					<DrillButton
						onClick={() =>
							onDrill({ href: item.href, items: children, title: item.title })
						}
						title={item.title}
					/>
				) : null}
			</li>
		);
	}
	return (
		<li>
			<NavFlyout
				aside={flyoutMark(children)}
				expanded={section.expanded(inSection)}
				head={head}
				href={item.href}
				items={children}
				onNavigate={onNavigate}
				onToggle={section.set}
				title={item.title}
			>
				{link}
			</NavFlyout>
			{section.inTree(inSection) ? (
				<Children
					index={index}
					items={children}
					onNavigate={onNavigate}
					pathname={pathname}
					trail={openTrail(children, (href) =>
						isOpenHref(pathname, search, href)
					)}
					tree={section.tree}
				/>
			) : null}
		</li>
	);
}

/** Home's row: the feed signed in, the landing signed out. */
const HOME: NavEntry = { href: "/", icon: HouseIcon, title: "Home" };

/**
 * The site navigation: Home and Search, then one short list of rows with no
 * section names (#742), Community, Chat and Market first. The bell sits beside
 * the account button (rail-account.tsx) and every other page lives in the
 * account menu ("Explore" signed out) until the player moves it (#849);
 * "More" only shows while the catalog
 * still leaves pages for it. Its links are always in the document (hidden
 * while closed), so crawlers still reach every page.
 */
export function NavList({
	mode,
	onMoreChange,
	onNavigate,
}: {
	mode: Mode;
	/** The viewer opened or closed "More" in the rail. */
	onMoreChange?: (open: boolean) => void;
	onNavigate?: () => void;
}) {
	const t = useT();
	const pathname = usePathname();
	const { data: me } = useMe();
	const viewer = viewerOf(me);
	const flags = useFlags();
	const moreId = useId();
	const { lang } = useI18n();
	const titled = useNavTitles();

	const inMore = moreNavGroups.some((group) =>
		group.items.some(
			(item) =>
				!item.external &&
				(isActivePath(pathname, item.href) ||
					(item.children ?? []).some((c) => isActivePath(pathname, c.href)))
		)
	);
	const [toggled, setToggled] = useState<boolean | null>(null);
	const moreOpen = mode === "drawer" || (toggled ?? inMore);
	// In the player's own order, with the rows they brought here from the
	// account menu and without the ones they hid or moved there (Customise).
	const primary = useNavPlaces().rows("main");
	const more = moreNavGroups
		.map((group) => ({
			...group,
			items: group.items
				.filter((item) => isNavVisible(item, viewer, flags))
				.map((item) => titled(item)),
		}))
		.filter((group) => group.items.length > 0);
	// Home and Search come first, so the rows after them move on.
	const place = (index: number) => index + 2;
	// "More" and what it holds come in after the first-level rows.
	const after = place(primary.length);
	// Shut, "More" shows the sum of the rows in it.
	const marks = useNavMarks();
	const inside = moreOpen
		? NO_MARK
		: marks(more.flatMap((group) => group.items));
	// The phone drawer's steps into a row's pages (#893); none at the top.
	const [steps, setSteps] = useState<DrillLevel[]>([]);
	const drill =
		mode === "drawer"
			? (level: DrillLevel) => setSteps((open) => [...open, level])
			: undefined;
	const step = steps.at(-1);
	if (drill && step) {
		return (
			<nav aria-label={t("Main")} className="flex flex-col" lang={lang}>
				<OpenQueryWatch />
				<DrillStep
					level={step}
					onBack={() => setSteps((open) => open.slice(0, -1))}
					onDrill={drill}
					onNavigate={onNavigate}
					pathname={pathname}
				/>
			</nav>
		);
	}

	// Home, then Search right under it, as on the phone bar (Jia Wei, 1 Dec
	// 2026, titan#545). The logo leads home too.
	const home = (
		<Row
			index={0}
			item={titled(HOME)}
			mode={mode}
			onNavigate={onNavigate}
			pathname={pathname}
			viewer={viewer}
		/>
	);
	// The rail's search is the ⌘K row; the drawer links to the search page,
	// like the Search tab of the phone bar.
	const search =
		mode === "rail" ? (
			<li style={order(1)}>
				<CommandMenu variant="rail" />
			</li>
		) : (
			<Row
				index={1}
				item={{ href: "/search", icon: SearchIcon, title: t("Search") }}
				mode={mode}
				onNavigate={onNavigate}
				pathname={pathname}
				viewer={viewer}
			/>
		);

	return (
		<nav aria-label={t("Main")} className="flex flex-col" lang={lang}>
			<OpenQueryWatch />
			<ul className="space-y-0.5">
				{/* Secret Santa and the Advent calendar lead in season (#1334). */}
				<FestiveNav mode={mode} onNavigate={onNavigate} pathname={pathname} />
				{home}
				{search}
				{primary.map(({ entry, head, id }, index) => (
					<Row
						head={head}
						index={place(index)}
						item={entry}
						key={id}
						mode={mode}
						onDrill={drill}
						onNavigate={onNavigate}
						pathname={pathname}
						viewer={viewer}
					/>
				))}
				{mode === "drawer" ? (
					<li>
						<button
							className={cn(
								"flex w-full items-center gap-4 rounded-full p-3 text-left text-[19px] text-muted-foreground leading-6 transition-colors hover:bg-muted",
								FOCUS
							)}
							onClick={() => {
								onNavigate?.();
								openCustomise();
							}}
							type="button"
						>
							<SlidersHorizontalIcon
								aria-hidden="true"
								className="size-6 shrink-0"
								strokeWidth={1.8}
							/>
							<span className="truncate">{t("Customise menu")}</span>
						</button>
					</li>
				) : null}
				{mode === "rail" && more.length > 0 ? (
					<li>
						<button
							aria-controls={moreId}
							aria-expanded={moreOpen}
							className={cn(
								"rail-row h-12 text-[19px] leading-6",
								FOCUS,
								inMore && "font-bold"
							)}
							onClick={() => {
								setToggled(!moreOpen);
								onMoreChange?.(!moreOpen);
							}}
							style={order(after)}
							title={inside.why ? undefined : t("More")}
							type="button"
						>
							<span className={ICON_BOX}>
								<RowIcon
									active={inMore}
									badge={inside.count || undefined}
									claim={inside.claim}
									icon={CircleEllipsisIcon}
									why={inside.why}
								/>
							</span>
							<span className="rail-label flex items-center gap-2">
								{t("More")}
								<ChevronDownIcon
									aria-hidden="true"
									className={cn(
										"size-4 text-muted-foreground transition-transform",
										moreOpen && "rotate-180"
									)}
								/>
							</span>
							<SpokenCount {...inside} />
						</button>
					</li>
				) : null}
			</ul>
			<div className="pb-2" hidden={!moreOpen} id={moreId}>
				{more.map((group, groupIndex) => {
					const { items } = group;
					// One step per group, not per row: a long list must not trail in.
					const at = after + 1 + groupIndex;
					return (
						<section key={group.title}>
							{/* In the closed rail the heading keeps its room: the gap it
							    leaves is what sets the groups of icons apart. */}
							<h2
								className={cn(
									"pt-4 pb-1 font-bold font-display text-[13px] text-muted-foreground uppercase tracking-[0.1em]",
									mode === "rail" ? "rail-label px-3.5" : "px-4"
								)}
								style={mode === "rail" ? order(at) : undefined}
							>
								{t(group.title)}
							</h2>
							<ul className="space-y-px">
								{items.map((item) => (
									<Row
										index={at}
										item={item}
										key={item.href}
										mode={mode}
										onDrill={drill}
										onNavigate={onNavigate}
										pathname={pathname}
										small
										viewer={viewer}
									/>
								))}
							</ul>
						</section>
					);
				})}
			</div>
		</nav>
	);
}
