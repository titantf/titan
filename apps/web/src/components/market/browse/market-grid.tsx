"use client";

import type { BrowsePage } from "@hype/contracts/market-browse";
import { compactNumber } from "@hype/contracts/number-format";
import {
	type InfiniteData,
	keepPreviousData,
	type UseInfiniteQueryResult,
	useInfiniteQuery,
} from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { type ReactNode, useRef } from "react";
import { ListLine } from "@/components/items/picker/list-bar";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { PinnedBar } from "@/components/site/pinned-bar";
import { RememberedReset } from "@/components/site/remembered-list";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { scrollBehavior } from "@/lib/a11y";

import { MARKET_KEY } from "../use-market-action";
import {
	browseApiQuery,
	type MarketFilters,
	marketFiltersQuery,
} from "./filters";
import { fetchBrowse } from "./market-api";
import { MarketBar } from "./market-filters";
import { GridBody } from "./market-grid-parts";

/** "128 items", or 'for "hat"' behind it while a search is on. */
function resultWords(
	total: number | undefined,
	q: string,
	loading: boolean,
	t: Translate
): string {
	if (total === undefined) {
		return loading ? t("Loading the market") : "";
	}
	const count = compactNumber(total);
	if (q) {
		return total === 1
			? t('1 item for "{q}"', { q })
			: t('{count} items for "{q}"', { count, q });
	}
	return total === 1 ? t("1 item") : t("{count} items", { count });
}

/**
 * The grid of the market: one card per item with active listings, with the
 * shared bar above it. Everything is asked from GET /api/market/browse;
 * nothing is filtered in the browser. The bar stays on screen, on a phone
 * with `phoneAction` (the Sell button) in it.
 */
export function MarketGrid({
	filters,
	initialFilters,
	initialPage,
	signedIn,
	onChange,
	onClear,
	onSell,
	phoneAction,
}: {
	filters: MarketFilters;
	/** The filters `initialPage` was fetched for on the server. */
	initialFilters: MarketFilters;
	initialPage?: BrowsePage;
	signedIn: boolean;
	onChange: (patch: Partial<MarketFilters>) => void;
	onClear: () => void;
	onSell: () => void;
	phoneAction: ReactNode;
}) {
	const t = useT();
	const top = useRef<HTMLElement>(null);
	const query = browseApiQuery(filters, { signedIn });
	const seeded =
		JSON.stringify(query) ===
		JSON.stringify(browseApiQuery(initialFilters, { signedIn }));
	// Endless scroll (#873): `filters.page` is where the list starts (1 unless
	// an old numbered link or the no-script "Load more" asked for a later
	// one); the pages after it load as the end of the grid nears the screen.
	const list = useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialData:
			seeded && initialPage
				? { pageParams: [filters.page], pages: [initialPage] }
				: undefined,
		initialPageParam: filters.page,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			fetchBrowse({ ...query, page: Number(pageParam) }),
		queryKey: [...MARKET_KEY, "browse", "list", query],
		// `initialData` is optional: the result can still be pending.
	}) as UseInfiniteQueryResult<InfiniteData<BrowsePage>>;
	const { error, isPending, isPlaceholderData, refetch } = list;
	const pages = list.data?.pages;
	const first = pages?.[0];
	const data: BrowsePage | undefined = first
		? { ...first, items: uniqueItems(pages, (group) => group.item.id) }
		: undefined;
	const pathname = usePathname();
	const nextHref = `${pathname}?${marketFiltersQuery({
		...filters,
		page: (pages?.at(-1)?.page ?? filters.page) + 1,
	})}`;

	// A filter change starts again at page 1.
	const change = (patch: Partial<MarketFilters>) =>
		onChange({ page: 1, ...patch });
	const toPage = (page: number) => {
		onChange({ page });
		top.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
	};
	const total = data?.total;

	return (
		<section
			aria-label={t("Items for sale")}
			className="scroll-mt-16"
			ref={top}
		>
			<PinnedBar>
				<MarketBar
					action={phoneAction}
					facets={data?.facets}
					filters={filters}
					onChange={change}
					onClear={onClear}
					shown={total}
					signedIn={signedIn}
				/>
			</PinnedBar>
			<div className="py-2">
				<ListLine
					action={<RememberedReset />}
					status={resultWords(total, filters.q, isPending, t)}
				/>
			</div>
			<GridBody
				data={data}
				error={error}
				filters={filters}
				loading={isPending}
				onClear={onClear}
				onPage={toPage}
				onRetry={() => refetch()}
				onSell={onSell}
				signedIn={signedIn}
				stale={isPlaceholderData}
			/>
			{data && data.items.length > 0 ? (
				<InfiniteEnd
					count={data.items.length}
					nextHref={nextHref}
					noun="items"
					query={list}
					skeletonClassName="h-48 rounded-2xl"
				/>
			) : null}
		</section>
	);
}
