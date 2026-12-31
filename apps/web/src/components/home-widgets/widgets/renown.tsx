"use client";

import { Button } from "@hype/ui/components/button";
import { ArrowUpRightIcon, HandshakeIcon } from "lucide-react";

import {
	RENOWN_BANNER,
	RENOWN_PLAYLISTS,
	RENOWN_PROMO_COPY,
	renownPromoHref,
} from "@/components/admin/renown-promo";
import {
	GLOBAL_KEYS,
	useSiteAlerts,
} from "@/components/admin/site-announcements";
import { useT } from "@/i18n/provider";
import { cssUrl } from "@/lib/css-url";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import { WidgetCard } from "../widget-card";

/**
 * Renown, Titan's sister community for PvE (#536): its banner, what it is,
 * its four playlists with how long a run takes, and Play Renown (renown.tf,
 * new tab, with the campaign parameters). Always on for a player who keeps
 * the widget; hiding the widget is the way to put it away. The staff switch
 * on /admin/alerts (`promos.renown`) only drives the dismissible
 * announcement card on every page; while that card is up in the rail this
 * widget draws nothing, so the rail never shows Renown twice.
 */
export function RenownWidget() {
	const t = useT();
	const announced = useSiteAlerts(GLOBAL_KEYS).some(
		(item) => item.kind === "renown"
	);
	if (announced) {
		return null;
	}
	const href = renownPromoHref();
	return (
		<WidgetCard title={t(HOME_WIDGET_TITLES.renown)}>
			<section aria-label={t("Sister community: Renown")} data-promo="renown">
				<div
					aria-hidden="true"
					className="relative h-28 overflow-hidden rounded-xl bg-center bg-cover bg-foreground/[0.06]"
					style={{ backgroundImage: cssUrl(RENOWN_BANNER) }}
				>
					<span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-black/70 px-2 py-1 font-bold text-[10px] text-white uppercase tracking-[0.14em]">
						<HandshakeIcon className="size-3 shrink-0" />
						{t(RENOWN_PROMO_COPY.eyebrow)}
					</span>
				</div>
				<p className="mt-3 font-semibold text-sm leading-snug">
					{t(RENOWN_PROMO_COPY.title)}
				</p>
				<p className="mt-1 text-muted-foreground text-sm leading-snug">
					{t(RENOWN_PROMO_COPY.body)}
				</p>
				<ul className="mt-3 grid grid-cols-2 gap-2">
					{RENOWN_PLAYLISTS.map((list) => (
						<li
							className="min-w-0 rounded-xl bg-background/70 px-2.5 py-2"
							key={list.name}
						>
							<span className="block font-semibold text-sm leading-tight">
								{list.length}
							</span>
							<span className="mt-0.5 block truncate text-muted-foreground text-xs">
								{list.name}
							</span>
						</li>
					))}
				</ul>
				<Button
					className="mt-3 w-full"
					nativeButton={false}
					render={<a href={href} rel="noopener" target="_blank" />}
				>
					{t(RENOWN_PROMO_COPY.cta)}
					<ArrowUpRightIcon aria-hidden="true" data-icon="inline-end" />
					<span className="sr-only"> {t("(opens in a new tab)")}</span>
				</Button>
			</section>
		</WidgetCard>
	);
}
