"use client";

// The Outpost: the Marketplace's one trading page (#1356). TF2 items for TF2
// items, keys and metal, and the titan trade posts that had a board of their
// own: both kinds in one list (or one kind, picked above the list), each
// listing badged with its kind. Open trades in one list the way TF2 Outpost
// showed them, a search that looks at either side of a trade, bookmarks,
// your own trades, and the page that posts one. A TF2 trade itself happens
// in Steam; a titan one through a titan.tf trade offer.

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PlusIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { MyPosts } from "@/components/market/posts/my-posts";
import { PageHeader } from "@/components/site/page-header";
import { SectionCount } from "@/components/site/section-count";
import { SectionVisit } from "@/components/site/section-visit";
import { useMe } from "@/hooks/use-me";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { Choice } from "../choice";
import { BookmarksList } from "./bookmarks-list";
import { LookChoice } from "./look-choice";
import { OneTrade } from "./one-trade";
import {
	ANY_LOOK,
	type GoTo,
	hasLook,
	MAX_ITEM_SEARCH,
	type OutpostAddress,
	type OutpostKind,
	type OutpostShow,
	useOutpostAddress,
} from "./outpost-address";
import { KindChoice, PICK, SideChoice } from "./outpost-choices";
import {
	BothTrades,
	NEW_POST_HREF,
	PostChooser,
	TitanBoard,
} from "./outpost-titan";
import { PostTrade } from "./post-trade";
import { KIND_NAMES, KindBadge, type TradeKind } from "./trade-kind";
import { TradeList } from "./trade-list";
import { type Bookmarks, useBookmarks } from "./use-bookmarks";
import { useMyTrades, useOpenTrades } from "./use-trades";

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
		<div className="flex flex-col items-center gap-3 rounded-xl bg-card p-8 text-center">
			<p className="font-display font-extrabold text-xl uppercase leading-none">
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
	kind,
	meId,
	post,
}: {
	address: OutpostAddress;
	bookmarks: Bookmarks;
	goTo: GoTo;
	/** TF2 items alone, or both kinds in one list. */
	kind: "both" | "tf2";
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
	const searching = address.item !== "" || (kind === "tf2" && hasLook(address));
	const clear = (
		<Button
			onClick={() => {
				window.clearTimeout(pause.current);
				setTyped("");
				goTo({ ...ANY_LOOK, item: "", side: "any" }, "replace");
			}}
			size="sm"
			variant="secondary"
		>
			Clear search
		</Button>
	);
	const empty = searching ? (
		<Nothing action={clear}>No trades for that</Nothing>
	) : (
		<Nothing action={post}>No open trades</Nothing>
	);
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2">
				<div className="relative min-w-0 flex-1 basis-56">
					<SearchIcon
						aria-hidden
						className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						aria-label="Search trades by item"
						className="h-9 pl-8"
						maxLength={MAX_ITEM_SEARCH}
						onChange={(event) => type(event.target.value)}
						placeholder={
							kind === "tf2"
								? "Search items, skins and effects"
								: "Search items"
						}
						type="search"
						value={typed}
					/>
				</div>
				{kind === "tf2" ? (
					<>
						<LookChoice address={address} goTo={goTo} />
						<SideChoice goTo={goTo} side={address.side} />
					</>
				) : null}
			</div>
			{kind === "tf2" ? (
				<Tf2Trades
					bookmarks={bookmarks}
					empty={empty}
					meId={meId}
					search={address}
				/>
			) : (
				<BothTrades
					bookmarks={bookmarks}
					empty={empty}
					meId={meId}
					q={address.item}
				/>
			)}
		</div>
	);
}

function Tf2Trades({
	bookmarks,
	empty,
	meId,
	search,
}: {
	bookmarks: Bookmarks;
	empty: ReactNode;
	meId: string | null;
	search: OutpostAddress;
}) {
	const query = useOpenTrades({ ...search, q: search.item });
	return (
		<TradeList bookmarks={bookmarks} empty={empty} meId={meId} query={query} />
	);
}

/** Your trades of one kind, or both kinds one under the other. */
function MyLists({
	bookmarks,
	kind,
	meId,
	post,
}: {
	bookmarks: Bookmarks;
	kind: OutpostKind;
	meId: string;
	post: ReactNode;
}) {
	const lists: Record<TradeKind, ReactNode> = {
		tf2: <MyTrades bookmarks={bookmarks} meId={meId} post={post} />,
		titan: <MyPosts />,
	};
	if (kind !== "both") {
		return lists[kind];
	}
	return (
		<div className="space-y-8">
			{(["titan", "tf2"] as const).map((one) => (
				<section
					aria-label={`Your trades for ${KIND_NAMES[one]}`}
					className="space-y-3"
					key={one}
				>
					<h3>
						<KindBadge kind={one} />
					</h3>
					{lists[one]}
				</section>
			))}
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
			<SectionVisit section="outpost">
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
			</SectionVisit>
		</div>
	);
}

/** The Outpost: titan and TF2 trade posts, their lists and forms. */
export function Outpost() {
	const { data: me } = useMe();
	const meId = me?.user.id ?? null;
	const [address, goTo] = useOutpostAddress();
	const bookmarks = useBookmarks();
	const kind: OutpostKind = address.kind;
	// Posting and the trader's own list need an account; signed out they
	// fall back to the open trades.
	const signedOut =
		meId === null && (address.show === "post" || address.show === "mine");
	const show: OutpostShow = signedOut ? "open" : address.show;
	// The board's `item` filter and the search share a key: a kind change
	// to or from titan items starts the search over.
	const onKind = (next: OutpostKind) =>
		goTo({
			kind: next,
			trade: "",
			// The quality, skin, wear and effect filters are for TF2 trades alone.
			...(next === "tf2" ? {} : ANY_LOOK),
			...(next === "titan" || kind === "titan"
				? { item: "", side: "any" as const }
				: {}),
		});

	const post = <PostButton goTo={goTo} kind={kind} signedIn={meId !== null} />;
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
	const listed = !address.trade && (show === "open" || show === "mine");

	return (
		<section aria-label="The Outpost" className="space-y-4">
			<PageHeader
				actions={show === "post" && !address.trade ? null : post}
				className="pb-0"
				description="Trade Titan and TF2 items with other players: say what you have and what you want, then swap item for item."
				title="The Outpost"
			/>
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
							{list.id === "mine" ? (
								<SectionCount className="ml-1.5" sections={["outpost"]} />
							) : null}
						</Choice>
					))}
			</nav>
			{listed ? <KindChoice kind={kind} onKind={onKind} /> : null}
			<OutpostView
				address={address}
				bookmarks={bookmarks}
				goTo={goTo}
				kind={kind}
				meId={meId}
				post={post}
				show={show}
			/>
		</section>
	);
}

/** Post a trade: titan posts have their own form, TF2 trades post here. */
function PostButton({
	goTo,
	kind,
	signedIn,
}: {
	goTo: GoTo;
	kind: OutpostKind;
	signedIn: boolean;
}) {
	if (!signedIn) {
		return (
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl(POST_HREF)} />}
			>
				Sign in to post a trade
			</Button>
		);
	}
	if (kind === "titan") {
		return (
			<Button nativeButton={false} render={<Link href={NEW_POST_HREF} />}>
				<PlusIcon aria-hidden data-icon="inline-start" />
				Post a trade
			</Button>
		);
	}
	return (
		<Button onClick={() => goTo({ show: "post", trade: "" })}>
			<PlusIcon aria-hidden data-icon="inline-start" />
			Post a trade
		</Button>
	);
}

/** The body of the Outpost for the list, trade or form its link names. */
function OutpostView({
	address,
	bookmarks,
	goTo,
	kind,
	meId,
	post,
	show,
}: {
	address: OutpostAddress;
	bookmarks: Bookmarks;
	goTo: GoTo;
	kind: OutpostKind;
	meId: string | null;
	post: ReactNode;
	show: OutpostShow;
}) {
	if (address.trade) {
		return (
			<OneTrade
				bookmarks={bookmarks}
				goTo={goTo}
				id={address.trade}
				meId={meId}
			/>
		);
	}
	if (show === "bookmarks") {
		return <BookmarksList bookmarks={bookmarks} meId={meId} />;
	}
	if (show === "open") {
		return kind === "titan" ? (
			<TitanBoard signedIn={meId !== null} />
		) : (
			<OpenTrades
				address={address}
				bookmarks={bookmarks}
				goTo={goTo}
				kind={kind}
				meId={meId}
				post={post}
			/>
		);
	}
	if (meId === null) {
		return null;
	}
	if (show === "mine") {
		return (
			<MyLists bookmarks={bookmarks} kind={kind} meId={meId} post={post} />
		);
	}
	return kind === "tf2" ? (
		<PostTrade
			onCancel={() => goTo({ show: "open" })}
			onPosted={(id) => goTo({ show: "mine", trade: id })}
		/>
	) : (
		<PostChooser onTf2={() => goTo({ kind: "tf2", show: "post" })} />
	);
}
