"use client";

import { linkTargetProps } from "@hype/contracts/own-site";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import {
	countWords,
	FOCUS,
	ICON_BOX,
	label,
	type Mode,
	order,
	RowIcon,
} from "@/components/site/nav-row";
import type { NavEntry } from "@/config/nav";
import type { MenuRow } from "@/hooks/use-new-in";
import type { Mark } from "@/lib/nav-marks";

import { NewBadge, NewTrail } from "./new-badge";
import { OutsideMark } from "./outside-mark";

/**
 * The closed rail has no room for the word "New": a dot on the row's icon,
 * which gives way to the word beside the label as the rail opens.
 */
export const newDot = (item: MenuRow) => (
	<NewBadge
		className="rail-closed-only absolute -top-1 -right-1.5"
		href={item.href}
		look="dot"
	/>
);

/** What is new, after a row's label: the row, or something under it. */
export const newWord = (
	item: MenuRow,
	{ claim, count }: Mark,
	rail: boolean,
	head: boolean
) => (
	<NewTrail
		className={rail ? "rail-label ml-2.5" : "-ml-1.5"}
		counted={claim || count > 0}
		head={head}
		row={item}
	/>
);

/** The counter for screen readers; the badge on the icon is a picture. */
export function SpokenCount({ claim, count, why }: Mark) {
	const words = countWords(count, claim, why);
	return words ? <span className="sr-only">, {words}</span> : null;
}

/** A row's look: the rail's icon column or the phone drawer's pill. */
export function rowClassFor(mode: Mode, small: boolean): string {
	if (mode === "rail") {
		return cn(
			"rail-row",
			FOCUS,
			small ? "h-9 text-[15px]" : "h-12 text-[19px] leading-6"
		);
	}
	return cn(
		"group flex items-center rounded-full transition-colors hover:bg-muted",
		FOCUS,
		small ? "gap-3.5 px-3 py-2 text-[15px]" : "gap-4 p-3 text-[19px] leading-6"
	);
}

/** What a link's own state adds: the open section, and room for its arrow. */
export const linkClassFor = (rail: boolean, open: boolean, pages: boolean) =>
	cn(
		open && "font-bold",
		open && !rail && "bg-muted",
		pages && (rail ? "rail-row-group" : "pr-14")
	);

/** A row that leaves the site: its icon, its name and the arrow. */
export function OutsideRow({
	className,
	icon,
	index,
	item,
	mode,
	onNavigate,
}: {
	className: string;
	icon: ReactNode;
	index: number;
	item: NavEntry;
	mode: Mode;
	onNavigate?: () => void;
}) {
	const rail = mode === "rail";
	return (
		<li>
			<a
				className={className}
				href={item.href}
				onClick={onNavigate}
				style={rail ? order(index) : undefined}
				title={item.title}
				{...linkTargetProps(item.href)}
			>
				{icon}
				<span className={label(mode)}>{item.title}</span>
				<OutsideMark
					className={rail ? "rail-label ml-2" : "ml-auto"}
					href={item.href}
				/>
			</a>
		</li>
	);
}

/** A row's icon with its badge, in the rail's icon column or on its own. */
export function RowGlyph({
	active,
	item,
	mark: { claim, count, why },
	rail,
	small,
}: {
	active: boolean;
	item: NavEntry;
	mark: Mark;
	rail: boolean;
	small: boolean;
}) {
	const glyph = (
		<RowIcon
			active={active}
			badge={count || undefined}
			claim={claim}
			icon={item.icon}
			mark={rail && !(claim || count) ? newDot(item) : undefined}
			small={small}
			why={why}
		/>
	);
	return rail ? <span className={ICON_BOX}>{glyph}</span> : glyph;
}
