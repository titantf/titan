"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	CalendarDaysIcon,
	GiftIcon,
	type LucideIcon,
	WalletCardsIcon,
} from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { useHuntInMenu } from "@/components/hunt/use-hunt-menu";
import {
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
import { useNavMarks } from "@/hooks/use-nav-marks";
import { useSeasonDecor } from "@/hooks/use-seasonal-theme";
import { useT } from "@/i18n/provider";
import {
	FESTIVE_NAV,
	type FestiveNavId,
	festiveNavAt,
} from "@/lib/festive-nav";
import { optionalPart } from "@/lib/optional-part";

import { IntentLink } from "./intent-link";
import { newDot, newWord, SpokenCount } from "./nav-row-parts";

// Every page ships the menu, so the drawings are a chunk of their own that
// loads with the first row that shows one (#2280).
const CalendarArt = dynamic(
	() => optionalPart(import("./festive-art").then((m) => m.CalendarArt)),
	{ ssr: false }
);
const HuntArt = dynamic(
	() => optionalPart(import("./festive-art").then((m) => m.HuntArt)),
	{
		ssr: false,
	}
);
const PresentArt = dynamic(
	() => optionalPart(import("./festive-art").then((m) => m.PresentArt)),
	{ ssr: false }
);

interface Row {
	/** Its own picture, while the Christmas look is on unless `allYear`. */
	Art: ComponentType;
	/** Its picture is not festive: it shows in every season and look. */
	allYear?: boolean;
	href: Route;
	icon: LucideIcon;
	title: string;
}

const ROWS: Record<FestiveNavId, Row> = {
	advent: { ...FESTIVE_NAV.advent, Art: CalendarArt, icon: CalendarDaysIcon },
	"secret-santa": {
		...FESTIVE_NAV["secret-santa"],
		Art: PresentArt,
		icon: GiftIcon,
	},
};

/** Only while a hunt runs, and for two weeks after somebody won it (#387). */
const HUNT_ROW: Row = {
	Art: HuntArt,
	allYear: true,
	href: "/hunt",
	icon: WalletCardsIcon,
	title: "The Hunt",
};

function FestiveRow({
	row: { allYear, Art, href, icon, title: name },
	decor,
	mode,
	onNavigate,
	pathname,
}: {
	row: Row;
	decor: boolean;
	mode: Mode;
	onNavigate?: () => void;
	pathname: string;
}) {
	const title = useT()(name);
	const rail = mode === "rail";
	const active = isActivePath(pathname, href);
	const mark = useNavMarks()([{ href }]);
	const glyph = (
		<span className="relative grid size-6 place-items-center">
			{decor || allYear ? (
				<>
					<Art />
					<span aria-hidden="true" className="absolute -top-1.5 -right-2 flex">
						<RowCount {...mark} />
					</span>
				</>
			) : (
				<RowIcon
					active={active}
					badge={mark.count || undefined}
					claim={mark.claim}
					icon={icon}
					why={mark.why}
				/>
			)}
			{rail && !(mark.claim || mark.count) ? newDot({ href }) : null}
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
				title={mark.why ? undefined : title}
			>
				<span className={rail ? ICON_BOX : "contents"}>{glyph}</span>
				<span className={label(mode)}>{title}</span>
				<SpokenCount {...mark} />
				{newWord({ href }, mark, rail, true)}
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
 * The Hunt (#387) comes first while staff run one, with its picture in every
 * season and look (#2280).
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
	const hunt = useHuntInMenu(hydrated);
	if (!hydrated) {
		return null;
	}
	const festive = festiveNavAt(Date.now()).map((id) => ROWS[id]);
	const rows = hunt ? [HUNT_ROW, ...festive] : festive;
	if (rows.length === 0) {
		return null;
	}
	return (
		<li className="mb-1" data-festive-nav="">
			<ul className="space-y-0.5">
				{rows.map((row) => (
					<FestiveRow
						decor={decor}
						key={row.href}
						mode={mode}
						onNavigate={onNavigate}
						pathname={pathname}
						row={row}
					/>
				))}
			</ul>
		</li>
	);
}
