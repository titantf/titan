"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	ChevronDownIcon,
	CircleEllipsisIcon,
	ExternalLinkIcon,
	SearchIcon,
	UserIcon,
} from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useId, useState } from "react";
import type { NavChild, NavEntry } from "@/config/nav";
import {
	isActivePath,
	isNavVisible,
	moreNavGroups,
	primaryNav,
} from "@/config/nav";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";

import { CommandMenu } from "./command-menu";
import type { Mode } from "./nav-row";
import { FOCUS, ICON_BOX, label, order, QuietCount, RowIcon } from "./nav-row";
import { NewBadge } from "./new-badge";
import { profileHref } from "./user-chip";

// Only signed-in rails carry the bell popover, so its code (the popover
// primitives) stays out of the shell everyone loads.
const RailNotifications = dynamic(
	() => import("./rail-notifications").then((m) => m.RailNotifications),
	{ loading: () => <div aria-hidden="true" className="h-12" /> }
);

function Children({
	index,
	items,
	mode,
	onNavigate,
	pathname,
}: {
	index: number;
	items: NavChild[];
	mode: Mode;
	onNavigate?: () => void;
	pathname: string;
}) {
	if (mode === "rail") {
		// A dot per page under the section's icon; the names fade in beside them.
		return (
			<ul className="pb-1.5">
				{items.map((child) => {
					const active = isActivePath(pathname, child.href);
					return (
						<li key={child.href}>
							<Link
								aria-current={active ? "page" : undefined}
								className={cn(
									"rail-row h-8 text-sm transition-colors",
									FOCUS,
									active
										? "text-foreground font-semibold"
										: "text-muted-foreground hover:text-foreground"
								)}
								href={child.href}
								onClick={onNavigate}
								style={order(index + 1)}
								title={child.title}
							>
								<span className={ICON_BOX}>
									<span
										aria-hidden="true"
										className={cn(
											"rounded-full",
											active
												? "bg-foreground size-2"
												: "bg-foreground/25 size-1.5"
										)}
									/>
								</span>
								<span className="rail-label">{child.title}</span>
							</Link>
						</li>
					);
				})}
			</ul>
		);
	}
	return (
		<ul className="mt-0.5 mb-1.5 ml-10 space-y-px">
			{items.map((child) => {
				const active = isActivePath(pathname, child.href);
				return (
					<li key={child.href}>
						<Link
							aria-current={active ? "page" : undefined}
							className={cn(
								"hover:bg-muted block truncate rounded-full px-3 py-1.5 text-sm transition-colors",
								FOCUS,
								active
									? "text-foreground font-semibold"
									: "text-muted-foreground hover:text-foreground"
							)}
							href={child.href}
							onClick={onNavigate}
						>
							{child.title}
						</Link>
					</li>
				);
			})}
		</ul>
	);
}

/**
 * The closed rail has no room for the word "New": a dot on the row's icon,
 * which gives way to the word beside the label as the rail opens.
 */
const newDot = (item: NavEntry) =>
	!item.external && item.newBadge ? (
		<NewBadge
			className="rail-closed-only absolute -top-1 -right-1.5"
			id={item.newBadge}
			look="dot"
		/>
	) : undefined;

/** The word "New" after a row's label, while its section is new. */
const newWord = (item: NavEntry, rail: boolean) =>
	!item.external && item.newBadge ? (
		<NewBadge
			className={rail ? "rail-label ml-2.5" : "-ml-1.5"}
			id={item.newBadge}
		/>
	) : null;

function Row({
	index,
	item,
	mode,
	onNavigate,
	pathname,
	small = false,
	badge,
	viewer,
}: {
	index: number;
	item: NavEntry;
	mode: Mode;
	onNavigate?: () => void;
	pathname: string;
	small?: boolean;
	badge?: number;
	viewer: { role?: string | null } | null;
}) {
	const flags = useFlags();
	const rail = mode === "rail";
	let rowClass: string;
	if (rail) {
		rowClass = cn(
			"rail-row",
			FOCUS,
			small ? "h-9 text-[15px]" : "h-12 text-[19px] leading-6"
		);
	} else {
		rowClass = cn(
			"group hover:bg-muted flex items-center rounded-full transition-colors",
			FOCUS,
			small
				? "gap-3.5 px-3 py-2 text-[15px]"
				: "gap-4 p-3 text-[19px] leading-6"
		);
	}
	const icon = (active: boolean, count?: number) => {
		const glyph = (
			<RowIcon
				active={active}
				badge={count}
				bell={item.href === "/notifications"}
				icon={item.icon}
				mark={rail ? newDot(item) : undefined}
				small={small}
			/>
		);
		return rail ? <span className={ICON_BOX}>{glyph}</span> : glyph;
	};
	if (item.external) {
		return (
			<li>
				<a
					className={rowClass}
					href={item.href}
					onClick={onNavigate}
					rel="noopener"
					style={rail ? order(index) : undefined}
					target="_blank"
					title={item.title}
				>
					{icon(false)}
					<span className={label(mode)}>{item.title}</span>
					<ExternalLinkIcon
						aria-hidden="true"
						className={cn(
							"size-3.5 opacity-60",
							rail ? "rail-label ml-2" : "ml-auto"
						)}
					/>
				</a>
			</li>
		);
	}
	const children = (item.children ?? []).filter((child) =>
		isNavVisible(child, viewer, flags)
	);
	const inSection =
		isActivePath(pathname, item.href) ||
		children.some((child) => isActivePath(pathname, child.href));
	const exact = pathname === item.href;
	return (
		<li>
			<Link
				aria-current={exact ? "page" : undefined}
				className={cn(
					rowClass,
					inSection && "font-bold",
					inSection && !rail && "bg-muted"
				)}
				data-active={inSection || undefined}
				href={item.href}
				onClick={onNavigate}
				style={rail ? order(index) : undefined}
				title={item.title}
			>
				{icon(inSection, badge)}
				<span className={label(mode)}>{item.title}</span>
				<QuietCount count={badge} rail={rail} />
				{newWord(item, rail)}
			</Link>
			{inSection && children.length > 0 ? (
				<Children
					index={index}
					items={children}
					mode={mode}
					onNavigate={onNavigate}
					pathname={pathname}
				/>
			) : null}
		</li>
	);
}

/**
 * The site navigation: first-level destinations, then every other page under
 * "More". The "More" links are always in the document (hidden while closed),
 * so crawlers and in-page search of links still reach every page.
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
	const pathname = usePathname();
	const { data: me } = useMe();
	const viewer = me?.user ?? null;
	const flags = useFlags();
	const moreId = useId();

	const profile = me ? profileHref(me.user.steamId) : null;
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
	const primary = primaryNav.filter((item) =>
		isNavVisible(item, viewer, flags)
	);
	// Search takes the place right under Home, so the rows after it move one on.
	const place = (index: number) => (index === 0 ? 0 : index + 1);
	// "More" and what it holds come in after the first-level rows.
	const after = place(primary.length) + (profile ? 1 : 0);

	// The rail's search is the ⌘K field; the drawer links to the search page,
	// like the Search tab of the phone bar.
	const search =
		mode === "rail" ? (
			<li style={order(1)}>
				<CommandMenu variant="rail" />
			</li>
		) : (
			<Row
				index={1}
				item={{ href: "/search", icon: SearchIcon, title: "Search" }}
				mode={mode}
				onNavigate={onNavigate}
				pathname={pathname}
				viewer={viewer}
			/>
		);

	return (
		<nav aria-label="Main" className="flex flex-col">
			<ul className="space-y-0.5">
				{primary.map((item, index) => (
					<Fragment key={item.href}>
						{/* Desktop: the bell opens a popover; the phone drawer links to the page. */}
						{mode === "rail" && me && item.href === "/notifications" ? (
							<li>
								<RailNotifications
									icon={item.icon}
									index={place(index)}
									pathname={pathname}
									title={item.title}
									unread={me.unreadNotifications}
								/>
							</li>
						) : (
							<Row
								badge={
									item.href === "/notifications"
										? me?.unreadNotifications
										: undefined
								}
								index={place(index)}
								item={item}
								mode={mode}
								onNavigate={onNavigate}
								pathname={pathname}
								viewer={viewer}
							/>
						)}
						{index === 0 ? search : null}
					</Fragment>
				))}
				{profile ? (
					<Row
						index={place(primary.length)}
						item={{
							href: profile as Route,
							icon: UserIcon,
							title: "Profile",
						}}
						mode={mode}
						onNavigate={onNavigate}
						pathname={pathname}
						viewer={viewer}
					/>
				) : null}
				{mode === "rail" ? (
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
							title="More"
							type="button"
						>
							<span className={ICON_BOX}>
								<RowIcon active={inMore} icon={CircleEllipsisIcon} />
							</span>
							<span className="rail-label flex items-center gap-2">
								More
								<ChevronDownIcon
									aria-hidden="true"
									className={cn(
										"text-muted-foreground size-4 transition-transform",
										moreOpen && "rotate-180"
									)}
								/>
							</span>
						</button>
					</li>
				) : null}
			</ul>
			<div className="pb-2" hidden={!moreOpen} id={moreId}>
				{moreNavGroups.map((group, groupIndex) => {
					const items = group.items.filter((item) =>
						isNavVisible(item, viewer, flags)
					);
					if (items.length === 0) {
						return null;
					}
					// One step per group, not per row: a long list must not trail in.
					const at = after + 1 + groupIndex;
					return (
						<section key={group.title}>
							{/* In the closed rail the heading keeps its room: the gap it
							    leaves is what sets the groups of icons apart. */}
							<h2
								className={cn(
									"font-display text-muted-foreground pt-4 pb-1 text-[13px] font-bold tracking-[0.1em] uppercase",
									mode === "rail" ? "rail-label px-3.5" : "px-4"
								)}
								style={mode === "rail" ? order(at) : undefined}
							>
								{group.title}
							</h2>
							<ul className="space-y-px">
								{items.map((item) => (
									<Row
										index={at}
										item={item}
										key={item.href}
										mode={mode}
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
