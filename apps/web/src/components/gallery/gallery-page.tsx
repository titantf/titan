"use client";

import type { Route } from "next";

import { formatNumber } from "@/lib/format";

import type { GalleryTab } from "./gallery-hero";
import { GalleryView } from "./gallery-view";
import type { GalleryOrder, GallerySet, GallerySetId } from "./types";

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", {
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});

/** The words of each wall. The old pages said "This is Titan.TF" and "Titan.TF History". */
const WALLS: Record<
	GallerySetId,
	{ order: GalleryOrder; title: string; varied: boolean }
> = {
	history: { order: "newest", title: "Titan history", varied: false },
	weare: { order: "shuffle", title: "This is Titan", varied: true },
};

/**
 * One of the two picture walls with its words: "This is Titan" (screenshots
 * and artwork from the community, the old weare.titan.tf) or "Titan history"
 * (screenshots from the making of the site and servers, history.titan.tf).
 */
export function GalleryPage({
	set,
	tabs,
	base,
	initialPhoto,
	seed,
	submitHref,
	onLoadMore,
}: {
	set: GallerySet;
	tabs: GalleryTab[];
	base: string;
	initialPhoto?: string;
	seed?: number;
	/** Where players send their own pictures (the old page linked Discord). */
	submitHref?: string;
	onLoadMore?: Parameters<typeof GalleryView>[0]["onLoadMore"];
}) {
	const wall = WALLS[set.id];
	const span =
		set.total > 0
			? `${MONTH_YEAR.format(new Date(set.from))} to ${MONTH_YEAR.format(new Date(set.to))}`
			: null;
	return (
		<GalleryView
			base={base}
			defaultOrder={wall.order}
			description={
				set.id === "weare" ? (
					<>
						<p>
							{formatNumber(set.total)} screenshots and artwork from our
							community{span ? `, ${span}` : ""}. This is why we are Titan.
						</p>
						{submitHref ? (
							<p>
								Want yours on the wall?{" "}
								<a
									className="text-brand-text font-medium underline-offset-4 hover:underline"
									href={submitHref}
									rel="noopener"
									target="_blank"
								>
									Send it in on Discord.
								</a>
							</p>
						) : null}
					</>
				) : (
					<p>
						{formatNumber(set.total)} screenshots from the making of Titan: old
						versions of the site, the shop, the servers. The dates are when each
						picture was added, not when it was taken.
					</p>
				)
			}
			initialPhoto={initialPhoto}
			montage={set.total > 0 ? `${base}/${set.id}/montage.webp` : undefined}
			onLoadMore={onLoadMore}
			reportHref={() => "/support/report" as Route}
			seed={seed}
			set={set}
			tabs={tabs}
			title={wall.title}
			varied={wall.varied}
		/>
	);
}
