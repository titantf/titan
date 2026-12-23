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
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { RefreshCwIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type RefObject, useEffect, useRef, useState } from "react";

import { CopyButton } from "@/components/core/copy-button";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import {
	QueryError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { SectionCount } from "@/components/site/section-count";
import { SectionVisit, useNewIds } from "@/components/site/section-visit";
import { SubNav, SubNavCount } from "@/components/site/sub-nav";
import { newFirst } from "@/hooks/use-news";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { announce } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { TRADE_COUNTS_KEY, tradesKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { OfferCard } from "./offer-card";
import type { OfferCounts, SearchedPage, TradeOffer, TradeUrl } from "./types";
import { LoadMore, useCursorList } from "./use-cursor-list";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

export type TradingView = "received" | "sent" | "history" | "url" | "faq";

const NAV: { view: TradingView; label: string }[] = [
	{ label: "Received", view: "received" },
	{ label: "Sent", view: "sent" },
	{ label: "History", view: "history" },
	{ label: "Trade URL", view: "url" },
	{ label: "FAQ", view: "faq" },
];

export function TradingNav({ view }: { view: TradingView }) {
	const { data: counts } = useQuery({
		queryFn: () => api.get<OfferCounts>("/api/market/trades/counts"),
		queryKey: TRADE_COUNTS_KEY,
		refetchInterval: livePoll(30_000),
	});
	return (
		<SubNav
			items={NAV.map((item) => {
				const count =
					item.view === "received" || item.view === "sent"
						? counts?.[item.view]
						: undefined;
				return {
					active: view === item.view,
					href:
						item.view === "received"
							? "/trading"
							: `/trading?view=${item.view}`,
					title: (
						<>
							{item.label}
							{count ? <SubNavCount value={count} /> : null}
							{item.view === "history" ? (
								<SectionCount className="ml-1.5" sections={["answers"]} />
							) : null}
						</>
					),
				};
			})}
			label="Trade offers"
		/>
	);
}

const EMPTY_TEXT: Record<OfferBox, string> = {
	history: "You have no trade offer history at this time.",
	received: "You have no received trade offers at this time.",
	sent: "You have no sent trade offers at this time.",
};

const EMPTY_LABEL = {
	history: "Past",
	received: "Received",
	sent: "Sent",
} as const;

type OfferBox = "received" | "sent" | "history";

/** Each box's own page (the "Show all" link of a search). */
const BOX_HREF: Record<OfferBox, Route> = {
	history: "/trading?view=history" as Route,
	received: "/trading",
	sent: "/trading?view=sent" as Route,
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
				announce(`New trade offer from ${fresh[0].sender.user.name}.`);
			} else if (fresh.length > 1) {
				announce(`${fresh.length} new trade offers.`);
			}
		}
		seen.current = { ids, q };
	}, [offers, box, loaded, q]);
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
					label={`Search ${EMPTY_LABEL[box].toLowerCase()} trade offers`}
					placeholder="Search by player name, SteamID or message"
				/>
				{firstPage ? (
					<SearchSummary
						clearHref={BOX_HREF[box]}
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
	const newIds = useNewIds();
	const empty = q ? (
		<NoMatches clearHref={BOX_HREF[box]} query={q} what="trade offers" />
	) : (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>{EMPTY_TEXT[box]}</EmptyTitle>
				<EmptyDescription>
					Share your trade URL so others can send you offers.
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
	return (
		<QueryState
			empty={empty}
			error={query.error}
			errorTitle="Couldn't load trade offers"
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
				aria-label={`${EMPTY_LABEL[box]} trade offers`}
				className="space-y-3 outline-none"
				ref={listRef}
				tabIndex={-1}
			>
				{newFirst(offers, (offer) => newIds.has(offer.id)).map((offer) => (
					<OfferCard key={offer.id} offer={offer} words={words} />
				))}
				<LoadMore query={query} />
			</section>
		</QueryState>
	);
}

/** Trade URL: https://<site>/trading/new?partner=<id>&secret=<key>. */
export function TradeUrlCard() {
	const [origin, setOrigin] = useState("");
	useEffect(() => setOrigin(window.location.origin), []);
	const { data, isPending, error, refetch } = useQuery({
		queryFn: () => api.get<TradeUrl>("/api/market/trades/url"),
		queryKey: [...MARKET_KEY, "trade-url"],
	});
	const regenerate = useMarketAction(
		(_: null, attempt) =>
			api.post("/api/market/trades/url/regenerate", undefined, attempt),
		{ success: () => "Your trade url was regenerated." }
	);
	const url = data
		? `${origin}/trading/new?partner=${data.partner}&secret=${data.secret}`
		: "";
	return (
		<section className="space-y-3 rounded-lg bg-tint p-4">
			<div>
				<h2 className="font-medium">Trade URL</h2>
				<p className="text-muted-foreground text-sm">
					Anyone with this link can send you trade offers. Regenerate it to
					invalidate the old one.
				</p>
			</div>
			{isPending ? <Skeleton className="h-8" /> : null}
			{error ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load your trade URL"
				/>
			) : null}
			{data ? (
				<div className="flex gap-2">
					<Input
						aria-label="Your trade URL"
						className="font-mono text-xs"
						readOnly
						value={url}
					/>
					<CopyButton
						label="Copy trade URL"
						size="icon"
						value={url}
						variant="outline"
					/>
					<Button
						disabled={regenerate.isPending}
						onClick={() => regenerate.mutate(null)}
						variant="outline"
					>
						<RefreshCwIcon data-icon="inline-start" />
						Regenerate
					</Button>
				</div>
			) : null}
		</section>
	);
}

export function TradeFaq() {
	return (
		<Accordion className="rounded-lg bg-tint px-4">
			<AccordionItem value="secret">
				<AccordionTrigger>What is a secret key?</AccordionTrigger>
				<AccordionContent>
					A secret key is a randomly generated string of 8 alphanumeric
					characters. It forms part of your trade URL and restricts who can send
					you trade offers. You can regenerate it on the{" "}
					<Link className="underline" href="/trading?view=url">
						Trade URL
					</Link>{" "}
					page.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="share">
				<AccordionTrigger>Can I share my trade url?</AccordionTrigger>
				<AccordionContent>
					Yes, you can share your trade url with anyone you want to trade with.
					Players with your trade url have the ability to send you trade offers.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="send">
				<AccordionTrigger>
					How do I send a trade offer to someone?
				</AccordionTrigger>
				<AccordionContent>
					You need their trade url. Ask them for it (they can find it on their{" "}
					<Link className="underline" href="/trading?view=url">
						Trade URL
					</Link>{" "}
					page) and open it to build an offer.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="expire">
				<AccordionTrigger>Do trade offers expire?</AccordionTrigger>
				<AccordionContent>
					Trade offers expire 2 weeks after creation. If a trade offer is still
					pending 2 weeks after creation, it is automatically cancelled.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="escrow">
				<AccordionTrigger>
					Are my items held while an offer is pending?
				</AccordionTrigger>
				<AccordionContent>
					No. Items and funds stay with their owners until the offer is
					accepted. If anything is missing at that point the offer ends
					automatically.
				</AccordionContent>
			</AccordionItem>
		</Accordion>
	);
}
