"use client";

import {
	TITLE_HOLDERS_CARD_ROWS,
	type TitleHolders,
	type TitleHoldersRow,
} from "@hype/contracts/title-holders";
import { useQuery } from "@tanstack/react-query";
import { CrownIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
} from "@/components/home-widgets/widget-card";
import { WidgetFailed } from "@/components/home-widgets/widget-failed";
import { SkeletonOf } from "@/components/site/skullet";
import { api } from "@/lib/api-client";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import { TITLES_PATH } from "./query";
import { TITLE_HOLDERS_HREF, TitleHolderLine } from "./title-holders";

/** The list is shared for a minute on the server. */
const STALE_MS = 60_000;

/** The skeleton's layout only: never shown. */
const SAMPLE_ROW: TitleHoldersRow = {
	color: null,
	count: 1,
	holders: [
		{
			player: {
				avatar: "",
				flair: null,
				name: "Player name",
				nameColor: "",
				steamId: "0",
			},
			since: "2026-01-01T00:00:00.000Z",
		},
	],
	icon: "gift",
	id: "sample",
	itemId: null,
	kind: "daily",
	name: "Title name",
	since: "2026-01-01T00:00:00.000Z",
	tone: "gold",
	until: null,
};
const sampleOf = (rows: number): TitleHolders => ({
	rows: Array.from({ length: rows }, (_, i) => ({
		...SAMPLE_ROW,
		id: `sample-${i}`,
	})),
	total: rows,
});

/**
 * Home page card: who holds each title right now, one row per title (the
 * earned season, legend and event titles first, then the region owners and
 * the titles of the day), with the holder's face and name and since when,
 * and a link to the full list.
 */
export function TitleHoldersCard() {
	const query = useQuery({
		queryFn: () =>
			api.get<TitleHolders>(
				`${TITLES_PATH}/holders?limit=${TITLE_HOLDERS_CARD_ROWS}&holders=1`
			),
		queryKey: ["titles", "holders", TITLE_HOLDERS_CARD_ROWS],
		retry: false,
		staleTime: STALE_MS,
	});
	const { data, isError } = query;
	let instead: ReactNode = null;
	if (isError && !data) {
		instead = (
			<WidgetFailed icon={CrownIcon} queries={[query]}>
				Title holders could not be loaded.
			</WidgetFailed>
		);
	} else if (data?.rows.length === 0) {
		instead = (
			<WidgetEmpty icon={CrownIcon}>
				Nobody holds a title right now.
			</WidgetEmpty>
		);
	}
	return (
		<WidgetCard
			action={<WidgetLink href={TITLE_HOLDERS_HREF}>See all</WidgetLink>}
			title={HOME_WIDGET_TITLES.titles}
		>
			{instead ?? (
				<SkeletonOf
					data={data}
					label="Loading the title holders"
					sample={sampleOf(TITLE_HOLDERS_CARD_ROWS)}
				>
					{(list) => (
						<ul className="-my-1.5">
							{list.rows.slice(0, TITLE_HOLDERS_CARD_ROWS).map((row) => (
								<TitleHolderLine key={row.id} row={row} />
							))}
						</ul>
					)}
				</SkeletonOf>
			)}
		</WidgetCard>
	);
}
