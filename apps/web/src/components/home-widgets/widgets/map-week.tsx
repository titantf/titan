"use client";

import { Countdown } from "@/components/casino/countdown";
import { MapCard } from "@/components/map-db/list/map-card";
import { useT } from "@/i18n/provider";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import { WidgetCard, WidgetLink } from "../widget-card";
import { useWidgetSeed } from "../widget-seed";

/**
 * The map of the week (titantf/titan#377): the map list's card and the time
 * until the next one, from the page's own read. Draws nothing without one.
 */
export function MapWeekWidget() {
	const t = useT();
	const { mapWeek } = useWidgetSeed();
	if (!mapWeek?.map) {
		return null;
	}
	return (
		<WidgetCard
			action={<WidgetLink href="/maps">{t("All maps")}</WidgetLink>}
			title={t(HOME_WIDGET_TITLES.mapweek)}
		>
			<MapCard map={mapWeek.map} wide />
			<p className="mt-2 text-muted-foreground text-xs">
				{t("Next map in")}{" "}
				<Countdown endedLabel={t("a moment")} to={mapWeek.endsAt} />
			</p>
		</WidgetCard>
	);
}
