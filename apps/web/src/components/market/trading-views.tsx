"use client";

import { searchWords } from "@hype/contracts/search-words";
import type { NewsSection } from "@hype/contracts/whats-new";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@hype/ui/components/accordion";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import { RefreshCwIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type RefObject, useEffect, useRef, useState } from "react";

import { CopyButton } from "@/components/core/copy-button";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import {
	firstLoadError,
	QueryError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { SectionVisit, useNewIds } from "@/components/site/section-visit";
import { TRADING_PAGES } from "@/config/trading-pages";
import { newFirst } from "@/hooks/use-news";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { useT } from "@/i18n/provider";
import { announce } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { tradesKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { NoOffers, type OfferBox } from "./no-offers";
import { OfferCard } from "./offer-card";
import type { SearchedPage, TradeOffer, TradeUrl } from "./types";
import { LoadMore, useCursorList } from "./use-cursor-list";
import { useLinkedOffer } from "./use-linked-offer";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

const LIST_LABEL: Record<OfferBox, string> = {
	history: "Past trade offers",
	received: "Received trade offers",
	sent: "Sent trade offers",
};

const SEARCH_LABEL: Record<OfferBox, string> = {
	history: "Search past trade offers",
	received: "Search received trade offers",
	sent: "Search sent trade offers",
};

/** The counter each box clears (#1559). */
const BOX_SECTION: Record<OfferBox, NewsSection | null> = {
	history: "answers",
	received: "offers",
	sent: null,
};

type OffersQuery = ReturnType<
	typeof useCursorList<TradeOffer, SearchedPage<TradeOffer>>
>["query"];

/** One box of trade offers, searchable by player name, SteamID or message. */
export function OffersList({ box }: { box: OfferBox }) {
	const t = useT();
	const q = useSearchParams().get("q")?.trim() ?? "";
	const words = searchWords(q);
	const {
		first: firstPage,
		items: offers,
		query,
	} = useCursorList<TradeOffer, SearchedPage<TradeOffer>>({
		params: { box, limit: 10, q: q || undefined },
		path: "/api/market/trades",
		queryKey: [...tradesKey(box), q],
		// Pending offers change when the other side acts.
		refetchInterval: box === "history" ? false : livePoll(30_000),
	});
	// Offers that arrive by polling are announced (sighted users see the new
	// card; screen-reader users would not know). A new search is not news.
	const seen = useRef<{ ids: Set<string>; q: string } | null>(null);
	const loaded = firstPage !== undefined;
	useEffect(() => {
		if (!loaded) {
			return;
		}
		const ids = new Set(offers.map((o) => o.id));
		const before = seen.current?.q === q ? seen.current.ids : null;
		if (before && box === "received") {
			const fresh = offers.filter(
				(o) => o.status === "pending" && !before.has(o.id)
			);
			if (fresh.length === 1 && fresh[0]) {
				announce(
					t("New trade offer from {name}.", { name: fresh[0].sender.user.name })
				);
			} else if (fresh.length > 1) {
				announce(t("{count} new trade offers.", { count: fresh.length }));
			}
		}
		seen.current = { ids, q };
	}, [offers, box, loaded, q, t]);
	useLinkedOffer(
		offers.map((offer) => offer.id),
		{ answered: box === "received", loaded },
		query
	);
	// Accept / decline / cancel moves the card out of this box: keep focus
	// in the list instead of dropping it to <body>.
	const listRef = useRef<HTMLDivElement>(null);
	useRefocusOnChange(offers.map((o) => o.id).join(","), () => {
		const first = listRef.current?.querySelector<HTMLElement>(
			"article button, article a"
		);
		return first ?? listRef.current;
	});
	return (
		<div className="space-y-4">
			<div className="max-w-xl space-y-2">
				<ListSearch
					label={t(SEARCH_LABEL[box])}
					placeholder={t("Player name, SteamID or message")}
				/>
				{firstPage ? (
					<SearchSummary
						clearHref={TRADING_PAGES[box].path}
						count={firstPage.total ?? offers.length}
						noun={["offer", "offers"]}
						query={q}
					/>
				) : null}
			</div>
			<SectionVisit section={BOX_SECTION[box]}>
				<OfferResults
					box={box}
					listRef={listRef}
					offers={offers}
					q={q}
					query={query}
					words={words}
				/>
			</SectionVisit>
		</div>
	);
}

function OfferResults({
	box,
	listRef,
	offers,
	q,
	query,
	words,
}: {
	box: OfferBox;
	listRef: RefObject<HTMLDivElement | null>;
	offers: TradeOffer[];
	q: string;
	query: OffersQuery;
	words: readonly string[];
}) {
	const t = useT();
	const newIds = useNewIds();
	const empty = q ? (
		<NoMatches
			clearHref={TRADING_PAGES[box].path}
			query={q}
			what="trade offers"
		/>
	) : (
		<NoOffers box={box} />
	);
	return (
		<QueryState
			empty={empty}
			error={firstLoadError(query)}
			errorTitle={t("Couldn't load trade offers")}
			isEmpty={offers.length === 0}
			loading={query.isPending}
			onRetry={() => query.refetch()}
			skeleton={
				<div className="space-y-3">
					<SkeletonList className="h-40" count={2} />
				</div>
			}
		>
			<section
				aria-label={t(LIST_LABEL[box])}
				className="space-y-3 outline-none"
				ref={listRef}
				tabIndex={-1}
			>
				{newFirst(offers, (offer) => newIds.has(offer.id)).map((offer) => (
					<OfferCard key={offer.id} offer={offer} words={words} />
				))}
				<LoadMore noun="offers" query={query} />
			</section>
		</QueryState>
	);
}

/** Trade URL: https://<site>/trading/new?partner=<id>&secret=<key>. */
export function TradeUrlCard() {
	const t = useT();
	const [origin, setOrigin] = useState("");
	useEffect(() => setOrigin(window.location.origin), []);
	const { data, isPending, error, refetch } = useQuery({
		queryFn: () => api.get<TradeUrl>("/api/market/trades/url"),
		queryKey: [...MARKET_KEY, "trade-url"],
	});
	const regenerate = useMarketAction(
		(_: null, attempt) =>
			api.post("/api/market/trades/url/regenerate", undefined, attempt),
		{ success: () => t("Your trade URL was regenerated.") }
	);
	const url = data
		? `${origin}/trading/new?partner=${data.partner}&secret=${data.secret}`
		: "";
	return (
		<section className="space-y-3 rounded-lg bg-tint p-4">
			<div>
				<h2 className="font-medium">{t("Trade URL")}</h2>
				<p className="text-muted-foreground text-sm">
					Players with this link can send you trade offers. Choose who may in
					your{" "}
					<Link className="underline" href="/settings/privacy#trading">
						privacy settings
					</Link>
					, or regenerate it to invalidate the old one.
				</p>
			</div>
			{isPending ? <Skeleton className="h-8" /> : null}
			{error ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title={t("Couldn't load your trade URL")}
				/>
			) : null}
			{data ? (
				<div className="flex flex-wrap gap-2">
					{/* Wraps, so the whole link shows; on phones on its own row. */}
					<Textarea
						aria-label={t("Your trade URL")}
						className="min-h-8 min-w-0 flex-1 basis-80 resize-none break-all py-1 text-sm"
						readOnly
						rows={2}
						value={url}
					/>
					<CopyButton
						label={t("Copy trade URL")}
						size="icon"
						value={url}
						variant="outline"
					/>
					<Button
						busy={regenerate.isPending}
						onClick={() => regenerate.mutate(null)}
						variant="outline"
					>
						<RefreshCwIcon data-icon="inline-start" />
						{t("Regenerate")}
					</Button>
				</div>
			) : null}
		</section>
	);
}

export function TradeFaq() {
	const t = useT();
	return (
		<Accordion className="rounded-lg bg-tint px-4">
			<AccordionItem value="secret">
				<AccordionTrigger>{t("What is a secret key?")}</AccordionTrigger>
				<AccordionContent>
					A secret key is a randomly generated string of 8 alphanumeric
					characters. It forms part of your trade URL and restricts who can send
					you trade offers. You can regenerate it on the{" "}
					<Link className="underline" href={TRADING_PAGES.url.path}>
						Trade URL
					</Link>{" "}
					page.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="share">
				<AccordionTrigger>{t("Can I share my trade URL?")}</AccordionTrigger>
				<AccordionContent>
					{t(
						"Yes, you can share your trade URL with anyone you want to trade with. Players with your trade URL have the ability to send you trade offers."
					)}
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="send">
				<AccordionTrigger>
					{t("How do I send a trade offer to someone?")}
				</AccordionTrigger>
				<AccordionContent>
					Some players show Send trade offer in the menu of their profile. For
					others you need their trade URL. Ask them for it (they can find it on
					their{" "}
					<Link className="underline" href={TRADING_PAGES.url.path}>
						Trade URL
					</Link>{" "}
					page) and open it to build an offer.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="expire">
				<AccordionTrigger>{t("Do trade offers expire?")}</AccordionTrigger>
				<AccordionContent>
					{t(
						"Trade offers expire 2 weeks after creation. If a trade offer is still pending 2 weeks after creation, it is automatically cancelled."
					)}
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="tax">
				<AccordionTrigger>{t("Is there a tax on trades?")}</AccordionTrigger>
				<AccordionContent>
					{t(
						"Items are never taxed. Credits and gems can be: the offer then shows the tax and what you get after it, before you accept."
					)}
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="escrow">
				<AccordionTrigger>
					{t("Are my items held while an offer is pending?")}
				</AccordionTrigger>
				<AccordionContent>
					{t(
						"No. Items and funds stay with their owners until the offer is accepted. If an item is gone by then, or the sender can't pay, the offer ends. If only the player who accepts can't pay, it stays open."
					)}
				</AccordionContent>
			</AccordionItem>
		</Accordion>
	);
}
