"use client";

// The Outpost: TF2 items for TF2 items, keys and metal, on the Marketplace.
// Open trades in one list the way TF2 Outpost showed them, a search that
// looks at either side of a trade, bookmarks, your own trades, and the slot
// page that posts one. The board keeps the posts; every trade itself
// happens in Steam.

import type { ListingSide } from "@hype/contracts/tf2-trading";
import { LISTING_SIDES } from "@hype/contracts/tf2-trading";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { ArrowLeftIcon, PlusIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { Choice } from "../choice";
import { BookmarksList } from "./bookmarks-list";
import type { GoTo, OutpostAddress, OutpostShow } from "./outpost-address";
import { MAX_ITEM_SEARCH, useOutpostAddress } from "./outpost-address";
import { SAMPLE_TRADE } from "./outpost-sample";
import { PostTrade } from "./post-trade";
import { TradeList } from "./trade-list";
import { TradeRow } from "./trade-row";
import type { Bookmarks } from "./use-bookmarks";
import { useBookmarks } from "./use-bookmarks";
import { useMyTrades, useOpenTrades, useTrade } from "./use-trades";

const SIDE_NAMES: Readonly<Record<ListingSide, string>> = {
	any: "Any",
	have: "Has",
	want: "Wants",
};
/** Any first, then the two sides, as Outpost's search had them. */
const SIDES = [...LISTING_SIDES].sort(
	(a, b) => Number(b === "any") - Number(a === "any")
);
const PICK = "h-9 px-3.5 font-medium text-sm";
const POST_HREF = "/market?tab=tf2&show=post";
const TYPING_PAUSE_MS = 300;

function Nothing({
	action,
	children,
}: {
	action?: ReactNode;
	children: string;
}) {
	return (
		<div className="bg-card flex flex-col items-center gap-3 rounded-xl p-8 text-center">
			<p className="font-display text-xl leading-none font-extrabold uppercase">
				{children}
			</p>
			{action}
		</div>
	);
}

function OpenTrades({
	address,
	bookmarks,
	goTo,
	meId,
	post,
}: {
	address: OutpostAddress;
	bookmarks: Bookmarks;
	goTo: GoTo;
	meId: string | null;
	/** The Post a trade action, for a board with no trade on it. */
	post: ReactNode;
}) {
	const [typed, setTyped] = useState(address.item);
	// Back, Forward or a cleared search changed the link: the field follows.
	const [linked, setLinked] = useState(address.item);
	if (address.item !== linked) {
		setLinked(address.item);
		if (address.item !== typed.trim()) {
			setTyped(address.item);
		}
	}
	// The link follows the field once typing pauses.
	const pause = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(pause.current), []);
	const type = (value: string) => {
		setTyped(value);
		window.clearTimeout(pause.current);
		pause.current = window.setTimeout(
			() => goTo({ item: value.trim() }, "replace"),
			TYPING_PAUSE_MS
		);
	};
	const query = useOpenTrades({ q: address.item, side: address.side });
	const searching = address.item !== "";
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2">
				<div className="relative min-w-0 flex-1 basis-56">
					<SearchIcon
						aria-hidden
						className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
					/>
					<Input
						aria-label="Search trades by item"
						className="h-9 pl-8"
						maxLength={MAX_ITEM_SEARCH}
						onChange={(event) => type(event.target.value)}
						placeholder="Search items"
						type="search"
						value={typed}
					/>
				</div>
				{/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields */}
				<div aria-label="Search in" className="flex gap-1.5" role="group">
					{SIDES.map((side) => (
						<Choice
							className={PICK}
							key={side}
							on={address.side === side}
							onClick={() => goTo({ side }, "replace")}
						>
							{SIDE_NAMES[side]}
						</Choice>
					))}
				</div>
			</div>
			<TradeList
				bookmarks={bookmarks}
				empty={
					searching ? (
						<Nothing
							action={
								<Button
									onClick={() => {
										window.clearTimeout(pause.current);
										setTyped("");
										goTo({ item: "", side: "any" }, "replace");
									}}
									size="sm"
									variant="secondary"
								>
									Clear search
								</Button>
							}
						>
							No trades for that
						</Nothing>
					) : (
						<Nothing action={post}>No open trades</Nothing>
					)
				}
				meId={meId}
				query={query}
			/>
		</div>
	);
}

function MyTrades({
	bookmarks,
	meId,
	post,
}: {
	bookmarks: Bookmarks;
	meId: string;
	post: ReactNode;
}) {
	const [closed, setClosed] = useState(false);
	const query = useMyTrades(closed ? "closed" : "live", true);
	return (
		<div className="space-y-4">
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields */}
			<div aria-label="Which trades" className="flex gap-1.5" role="group">
				<Choice className={PICK} on={!closed} onClick={() => setClosed(false)}>
					Open
				</Choice>
				<Choice className={PICK} on={closed} onClick={() => setClosed(true)}>
					Closed
				</Choice>
			</div>
			<TradeList
				bookmarks={bookmarks}
				empty={
					closed ? (
						<Nothing>No closed trades</Nothing>
					) : (
						<Nothing action={post}>No open trades</Nothing>
					)
				}
				meId={meId}
				query={query}
			/>
		</div>
	);
}

/** One trade on its own, with its comments open: what a shared link shows. */
function OneTrade({
	bookmarks,
	goTo,
	id,
	meId,
}: {
	bookmarks: Bookmarks;
	goTo: GoTo;
	id: string;
	meId: string | null;
}) {
	const trade = useTrade(id);
	return (
		<div className="space-y-4">
			<Button
				onClick={() => goTo({ show: "open", trade: "" })}
				size="sm"
				variant="secondary"
			>
				<ArrowLeftIcon aria-hidden data-icon="inline-start" />
				All trades
			</Button>
			<SkeletonOf
				data={trade.data}
				error={
					trade.error ? (
						<QueryError
							className="bg-card rounded-xl"
							error={trade.error}
							onRetry={() => trade.refetch()}
							title="Couldn't load this trade"
						/>
					) : undefined
				}
				label="Loading the trade"
				sample={SAMPLE_TRADE}
			>
				{(listing) => (
					<TradeRow
						bookmarks={bookmarks}
						key={listing.id}
						listing={listing}
						meId={meId}
						talking
					/>
				)}
			</SkeletonOf>
		</div>
	);
}

export function Outpost() {
	const { data: me } = useMe();
	const meId = me?.user.id ?? null;
	const [address, goTo] = useOutpostAddress();
	const bookmarks = useBookmarks();
	// Posting and the trader's own list need an account; signed out they
	// fall back to the open trades.
	const show: OutpostShow =
		meId === null && (address.show === "post" || address.show === "mine")
			? "open"
			: address.show;

	const post =
		meId === null ? (
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl(POST_HREF)} />}
			>
				Sign in to post a trade
			</Button>
		) : (
			<Button onClick={() => goTo({ show: "post", trade: "" })}>
				<PlusIcon aria-hidden data-icon="inline-start" />
				Post a trade
			</Button>
		);

	const lists: readonly { id: OutpostShow; name: string; on: boolean }[] = [
		{ id: "open", name: "Open trades", on: true },
		{
			id: "bookmarks",
			name: `Bookmarks ${bookmarks.count}`,
			// A list with nothing in it gets no entry.
			on: bookmarks.count > 0 || show === "bookmarks",
		},
		{ id: "mine", name: "My trades", on: meId !== null },
	];

	return (
		<section aria-label="The Outpost" className="space-y-4">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-3">
				<h2 className="font-display mr-2 text-2xl leading-none font-extrabold uppercase">
					The Outpost
				</h2>
				<nav aria-label="Outpost lists" className="flex flex-wrap gap-1.5">
					{lists
						.filter((list) => list.on)
						.map((list) => (
							<Choice
								className={PICK}
								key={list.id}
								on={!address.trade && show === list.id}
								onClick={() => goTo({ show: list.id, trade: "" })}
							>
								{list.name}
							</Choice>
						))}
				</nav>
				{show === "post" && !address.trade ? null : (
					<span className="ml-auto">{post}</span>
				)}
			</div>
			{address.trade ? (
				<OneTrade
					bookmarks={bookmarks}
					goTo={goTo}
					id={address.trade}
					meId={meId}
				/>
			) : null}
			{!address.trade && show === "open" ? (
				<OpenTrades
					address={address}
					bookmarks={bookmarks}
					goTo={goTo}
					meId={meId}
					post={post}
				/>
			) : null}
			{!address.trade && show === "bookmarks" ? (
				<BookmarksList bookmarks={bookmarks} meId={meId} />
			) : null}
			{!address.trade && show === "mine" && meId !== null ? (
				<MyTrades bookmarks={bookmarks} meId={meId} post={post} />
			) : null}
			{!address.trade && show === "post" && meId !== null ? (
				<PostTrade
					onCancel={() => goTo({ show: "open" })}
					onPosted={(id) => goTo({ show: "mine", trade: id })}
				/>
			) : null}
		</section>
	);
}
