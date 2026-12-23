"use client";

import type { SiteAlerts } from "@hype/contracts/admin";
import { cn } from "@hype/ui/lib/utils";
import { ChevronUpIcon, MegaphoneIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useCarousel } from "@/components/core/step-player/use-carousel";
import { fillsWindow } from "@/components/site/full-window";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { focusMainContent } from "@/lib/a11y";
import {
	type Announcement,
	announcementTitle,
	dismissAnnouncement,
	GLOBAL_KEYS,
	HOME_KEYS,
	useSiteAlerts,
} from "./site-announcements";

/*
 * The cards and their carousel (site-alert-deck.tsx) are a separate chunk:
 * the site shell only draws the corner pill, and the card loads when the pill
 * is pointed at, focused or opened.
 */
const loadDeck = () => import("./site-alert-deck");
const preloadDeck = () => {
	loadDeck().catch(() => undefined);
};

/** Stands in for the card while its chunk loads (a first open, rarely seen). */
function DeckLoading() {
	return (
		<LoadingPart label="Opening the announcement" loading>
			<div className="h-40 w-full rounded-2xl" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

const AnnouncementDeck = dynamic(
	() => loadDeck().then((m) => m.AnnouncementDeck),
	{ loading: DeckLoading, ssr: false }
);

/**
 * Announcements on every page that has no right column for them, and on
 * narrow windows: a small pill in the bottom right corner (above the phone's
 * tab bar) that opens the card over the page. Nothing sits on top of the page
 * any more. Mounted once, in the site shell; on `/` it carries the home
 * announcement too. Pages that fill the window down to their own controls have
 * none (site/full-window.ts): the pill would sit on chat's composer, the farm's toolbelt or Fort Fortune's SPIN button.
 * It stands left of the round buttons in that corner, above a page's reply bar,
 * and is hidden while that bar is open (components/site/corner.css).
 * The right column's own slot is SiteAlertRail (site-alert-rail.tsx).
 */
export function SiteAlertFloat({ initial }: { initial?: SiteAlerts | null }) {
	const pathname = usePathname();
	const alerts = useSiteAlerts(
		pathname === "/" ? HOME_KEYS : GLOBAL_KEYS,
		initial
	);
	const [open, setOpen] = useState(false);
	// The card here was opened to be read: it does not move on by itself.
	const deck = useCarousel(alerts.length, { autoPlay: false });
	const toggle = useRef<HTMLButtonElement>(null);
	const cardId = useId();
	const current = alerts[deck.at];

	useEffect(() => {
		if (!open) {
			return;
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				setOpen(false);
				toggle.current?.focus();
			}
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [open]);

	if (!current || fillsWindow(pathname)) {
		return null;
	}
	const dismiss = (item: Announcement) => {
		const last = alerts.length === 1;
		dismissAnnouncement(item);
		deck.setStep(0);
		if (last) {
			setOpen(false);
			focusMainContent();
		} else {
			toggle.current?.focus();
		}
	};
	return (
		<div
			className="corner-float corner-pill pointer-events-none fixed right-[calc(0.75rem+var(--corner-shift,0rem))] z-30 flex max-w-[calc(100vw-1.5rem-var(--corner-shift,0rem))] flex-col items-end gap-2 md:right-[calc(max(1rem,var(--rail-pad))+var(--corner-shift,0rem))] xl:group-has-data-announcement-rail/shell:hidden print:hidden"
			data-announcement-float
		>
			{open ? (
				// The open animation stays on the card and the scrolling moves to
				// the box inside it, so the shared scroll fade (#1120) still shows.
				<div
					className="fade-in slide-in-from-bottom-2 pointer-events-auto w-80 max-w-full animate-in rounded-2xl shadow-[0_18px_50px_-12px_rgb(0_0_0/0.45)] duration-200"
					id={cardId}
				>
					<div className="max-h-[min(70svh,34rem)] overflow-y-auto overscroll-contain rounded-2xl">
						<AnnouncementDeck alerts={alerts} deck={deck} onDismiss={dismiss} />
					</div>
				</div>
			) : null}
			<div className="pointer-events-auto flex h-10 max-w-full items-center rounded-full bg-foreground px-1 text-background shadow-[0_8px_24px_-8px_rgb(0_0_0/0.5)]">
				<button
					aria-controls={open ? cardId : undefined}
					aria-expanded={open}
					className="flex h-8 min-w-0 items-center gap-2 rounded-full pr-2 pl-2.5 font-bold text-sm outline-none transition-colors hover:bg-background/15 focus-visible:ring-2 focus-visible:ring-background"
					onClick={() => setOpen((value) => !value)}
					onFocus={preloadDeck}
					onPointerEnter={preloadDeck}
					ref={toggle}
					type="button"
				>
					<MegaphoneIcon aria-hidden="true" className="size-4 shrink-0" />
					<span className="sr-only">Announcement: </span>
					<span className="max-w-44 truncate">
						{announcementTitle(current)}
					</span>
					{alerts.length > 1 ? (
						<span className="shrink-0 rounded-full bg-background/20 px-1.5 text-xs">
							<span aria-hidden="true">+{alerts.length - 1}</span>
							<span className="sr-only">and {alerts.length - 1} more</span>
						</span>
					) : null}
					<ChevronUpIcon
						aria-hidden="true"
						className={cn(
							"size-4 shrink-0 transition-transform",
							open && "rotate-180"
						)}
					/>
				</button>
				{open ? null : (
					<button
						aria-label={`Dismiss announcement: ${announcementTitle(current)}`}
						className="grid size-8 shrink-0 place-items-center rounded-full outline-none transition-colors hover:bg-background/15 focus-visible:ring-2 focus-visible:ring-background"
						onClick={() => dismiss(current)}
						type="button"
					>
						<XIcon aria-hidden="true" className="size-4" />
					</button>
				)}
			</div>
		</div>
	);
}
