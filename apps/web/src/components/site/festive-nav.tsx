"use client";

import { NEWS_HREF } from "@hype/contracts/whats-new";
import { cn } from "@hype/ui/lib/utils";
import { CalendarDaysIcon, GiftIcon, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";

import {
	countWords,
	ICON_BOX,
	label,
	type Mode,
	order,
	RowCount,
	RowIcon,
	rowClass,
} from "@/components/site/nav-row";
import { isActivePath } from "@/config/nav";
import { useHydrated } from "@/hooks/use-hydrated";
import { useNews } from "@/hooks/use-news";
import { useSeasonDecor } from "@/hooks/use-seasonal-theme";
import {
	FESTIVE_NAV,
	type FestiveNavId,
	festiveNavAt,
} from "@/lib/festive-nav";

import { CalendarArt, PresentArt } from "./festive-art";
import { IntentLink } from "./intent-link";

const ICONS: Record<FestiveNavId, LucideIcon> = {
	advent: CalendarDaysIcon,
	"secret-santa": GiftIcon,
};

const ART: Record<FestiveNavId, ComponentType> = {
	advent: CalendarArt,
	"secret-santa": PresentArt,
};

function FestiveRow({
	id,
	decor,
	mode,
	onNavigate,
	pathname,
}: {
	id: FestiveNavId;
	decor: boolean;
	mode: Mode;
	onNavigate?: () => void;
	pathname: string;
}) {
	const rail = mode === "rail";
	const { href, title } = FESTIVE_NAV[id];
	const active = isActivePath(pathname, href);
	const Art = ART[id];
	const claim =
		useNews()?.sections.some(
			(one) => one.claim && NEWS_HREF[one.id] === href
		) ?? false;
	const glyph = (
		<span className="relative grid size-6 place-items-center">
			{decor ? (
				<>
					<Art />
					<span aria-hidden="true" className="absolute -top-1.5 -right-2 flex">
						<RowCount claim={claim} count={0} />
					</span>
				</>
			) : (
				<RowIcon active={active} claim={claim} icon={ICONS[id]} />
			)}
		</span>
	);
	return (
		<li>
			<IntentLink
				aria-current={pathname === href ? "page" : undefined}
				className={cn(
					rowClass(mode),
					active && "font-bold",
					active && !rail && "bg-muted"
				)}
				data-active={active || undefined}
				href={href}
				onClick={onNavigate}
				style={rail ? order(0) : undefined}
				title={title}
			>
				<span className={rail ? ICON_BOX : "contents"}>{glyph}</span>
				<span className={label(mode)}>{title}</span>
				{claim ? (
					<span className="sr-only">, {countWords(0, claim)}</span>
				) : null}
			</IntentLink>
		</li>
	);
}

/**
 * Is a page open that a festive row leads to right now? Its own row at the top
 * is the open one then, so the section it also sits in stays shut.
 */
export function useOnFestiveRow(pathname: string): boolean {
	const hydrated = useHydrated();
	return (
		hydrated &&
		festiveNavAt(Date.now()).some((id) =>
			isActivePath(pathname, FESTIVE_NAV[id].href)
		)
	);
}

/**
 * Secret Santa and the Advent Calendar above Home while they run (#1334),
 * every year by the date alone (lib/festive-nav.ts). While the Christmas look
 * is on each has a picture of its own (festive-art.tsx), a gift box and a
 * calendar with numbered doors; plain icons with the quiet look. They render
 * after hydration, so the server HTML stays the same whatever the date.
 */
export function FestiveNav({
	mode,
	onNavigate,
	pathname,
}: {
	mode: Mode;
	onNavigate?: () => void;
	pathname: string;
}) {
	const hydrated = useHydrated();
	const decor = useSeasonDecor() === "christmas";
	if (!hydrated) {
		return null;
	}
	const ids = festiveNavAt(Date.now());
	if (ids.length === 0) {
		return null;
	}
	return (
		<li className="mb-1" data-festive-nav="">
			<ul className="space-y-0.5">
				{ids.map((id) => (
					<FestiveRow
						decor={decor}
						id={id}
						key={id}
						mode={mode}
						onNavigate={onNavigate}
						pathname={pathname}
					/>
				))}
			</ul>
		</li>
	);
}
