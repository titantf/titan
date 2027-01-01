"use client";

import { cn } from "@hype/ui/lib/utils";
import { type CSSProperties, useState } from "react";

import { FOCUS, ICON_BOX, order } from "@/components/site/nav-row";
import type { NavChild } from "@/config/nav";
import { useNavMarks } from "@/hooks/use-nav-marks";
import { useRailStays } from "@/hooks/use-rail-stays";

import { IntentLink } from "./intent-link";
import { NavFlyout } from "./nav-flyout";
import { flyoutMark, NavMark } from "./nav-mark";
import { OutsideMark } from "./outside-mark";

/**
 * Whether a group of the sidebar tree is open: on the open page's trail
 * (`auto`) until the player opens or shuts it with its chevron. A new page
 * starts from its own trail again.
 */
export function useGroup(pathname: string) {
	const [toggled, setToggled] = useState<{ at: string; open: boolean } | null>(
		null
	);
	return {
		byHand: toggled?.at === pathname,
		expanded: (auto: boolean) =>
			toggled?.at === pathname ? toggled.open : auto,
		opened: toggled?.open === true,
		set: (open: boolean) => setToggled({ at: pathname, open }),
	};
}

/**
 * The pages under a first-level row of the rail. On the open page's section
 * (`auto`) they show by themselves only in a rail that stands open. One that
 * opens under the pointer keeps them shut, as they would be an empty gap
 * between its icons (#6241): they come as the flyout, or with the chevron.
 * Pages a player opened so stay on the section's own pages, and no row moves
 * away from the pointer that picks one. `inTree` puts them in the document
 * either way, and `tree` marks the ones no player opened, which src/rail.css
 * hides there.
 */
export function useSection(pathname: string) {
	const group = useGroup(pathname);
	const stays = useRailStays();
	return {
		expanded: (auto: boolean) =>
			group.expanded(auto && (stays || group.opened)),
		inTree: group.expanded,
		set: group.set,
		tree: { "data-auto": group.byHand || group.opened ? undefined : "" },
	};
}

/** One page of the tree, with its own pages under it while its group is open. */
function TreeItem({
	child,
	depth,
	index,
	onNavigate,
	pathname,
	trail,
}: {
	child: NavChild;
	depth: number;
	index: number;
	onNavigate?: () => void;
	pathname: string;
	trail: string[];
}) {
	const group = useGroup(pathname);
	const pages = child.pages ?? [];
	const onTrail = trail.includes(child.href);
	const current = trail.at(-1) === child.href;
	const expanded = pages.length > 0 && group.expanded(onTrail);
	const mark = useNavMarks()([child]);
	const link = (
		<IntentLink
			aria-current={current ? "page" : undefined}
			className={cn(
				"rail-row transition-colors",
				depth > 1 ? "h-7 text-[13px]" : "h-8 text-sm",
				pages.length > 0 && "rail-row-group",
				FOCUS,
				onTrail
					? "font-semibold text-foreground"
					: "text-muted-foreground hover:text-foreground"
			)}
			data-current={current || undefined}
			href={child.href}
			onClick={onNavigate}
			style={order(index + 1)}
			// A marked page says why in the mark's own tip.
			title={mark.why ? undefined : child.title}
		>
			<span className={ICON_BOX} />
			<span className="rail-label rail-tree-label">{child.title}</span>
			<NavMark className="rail-label ml-2" page={child} />
			<OutsideMark className="rail-label ml-2" href={child.href} />
			<span aria-hidden="true" className="rail-tree-mark" />
		</IntentLink>
	);
	return (
		<li className="relative" style={{ "--d": depth } as CSSProperties}>
			{pages.length > 0 ? (
				<NavFlyout
					aside={flyoutMark(pages)}
					expanded={expanded}
					href={child.href}
					items={pages}
					onNavigate={onNavigate}
					onToggle={group.set}
					title={child.title}
				>
					{link}
				</NavFlyout>
			) : (
				link
			)}
			{expanded ? (
				<Children
					depth={depth + 1}
					index={index}
					items={pages}
					onNavigate={onNavigate}
					pathname={pathname}
					trail={trail}
				/>
			) : null}
			{/* The indent guide of this level, through the row and its pages. */}
			<span aria-hidden="true" className="rail-guide" />
		</li>
	);
}

/**
 * A rail row's pages as a tree under it (titan#893), to any depth: a thin
 * guide line per level instead of dots, the open page marked on its line
 * and its parents open. In the closed rail the first level's line stays
 * under the section's icon and the mark slides onto it (a touch screen drops
 * the tree there, see `rail-tree` in rail.css). `items` and their
 * pages are the ones this viewer may see; `trail` is the open page's path
 * (nav-flyout-model.ts, openTrail); `tree` comes from useSection.
 */
export function Children({
	depth = 1,
	index,
	items,
	onNavigate,
	pathname,
	trail,
	tree,
}: {
	depth?: number;
	index: number;
	items: NavChild[];
	onNavigate?: () => void;
	pathname: string;
	trail: string[];
	tree?: { "data-auto"?: string };
}) {
	return (
		<ul className={depth === 1 ? "rail-tree pb-1.5" : undefined} {...tree}>
			{items.map((child) => (
				<TreeItem
					child={child}
					depth={depth}
					index={index}
					key={child.href}
					onNavigate={onNavigate}
					pathname={pathname}
					trail={trail}
				/>
			))}
		</ul>
	);
}
