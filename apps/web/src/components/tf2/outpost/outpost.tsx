"use client";

// The Outpost (/outpost): the site's one trading page (#1356). TF2 items for TF2
// items, keys and metal, and the titan trade posts that had a board of their
// own: both kinds in one list (or one kind, picked above the list), each
// listing badged with its kind. Open trades in one list the way TF2 Outpost
// showed them, a search that looks at either side of a trade, bookmarks,
// your own trades, and the page that posts one. A TF2 trade itself happens
// in Steam; a titan one through a titan.tf trade offer.
//
// The server draws the page with its lists still loading. What only some views
// show (the titan board, your posts, the form, the TF2 filters) is loaded when
// it is asked for, so the open trades do not wait for it (#1459).

import { Button } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";

import { ListSearchBox } from "@/components/items/picker/list-bar";
import { PageHeader } from "@/components/site/page-header";
import { SkeletonList } from "@/components/site/query-state";
import { SectionCount } from "@/components/site/section-count";
import { SectionVisit } from "@/components/site/section-visit";
import { Choice } from "@/components/tf2/choice";
import { OUTPOST_PAGES, type OutpostShow } from "@/config/outpost-pages";
import { useMe } from "@/hooks/use-me";
import { usePageTitle } from "@/hooks/use-page-title";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import {
	ANY_LOOK,
	type GoTo,
	hasLook,
	MAX_ITEM_SEARCH,
	type OutpostAddress,
	type OutpostKind,
	useOutpostAddress,
} from "./outpost-address";
import { KindChoice, PICK, SideChoice } from "./outpost-choices";
import { NEW_POST_HREF, PostChooser } from "./post-chooser";
import { KIND_NAMES, KindBadge, type TradeKind } from "./trade-kind";
import { type Bookmarks, useBookmarks } from "./use-bookmarks";
import { useMyTrades, useOpenTrades } from "./use-trades";

function Opening() {
	return (
		<div className="space-y-3">
			<SkeletonList className="h-44 rounded-xl" count={3} />
		</div>
	);
}

// The lists are drawn on the server too, still loading: their code comes beside
// the page's own, which works without waiting for it.
const BothTrades = dynamic(
	() => import("./outpost-titan").then((m) => m.BothTrades),
	{ loading: Opening }
);
const TradeList = dynamic(
	() => import("./trade-list").then((m) => m.TradeList),
	{ loading: Opening }
);
const BookmarksList = dynamic(
	() => import("./bookmarks-list").then((m) => m.BookmarksList),
	{ loading: Opening }
);
const OneTrade = dynamic(() => import("./one-trade").then((m) => m.OneTrade), {
	loading: Opening,
});

const TitanBoard = dynamic(
	() => import("./titan-board").then((m) => m.TitanBoard),
	{ loading: Opening, ssr: false }
);
const MyPosts = dynamic(
	() => import("@/components/market/posts/my-posts").then((m) => m.MyPosts),
	{ loading: Opening, ssr: false }
);
const PostTrade = dynamic(
	() => import("./post-trade").then((m) => m.PostTrade),
	{ loading: Opening, ssr: false }
);
const LookChoice = dynamic(
	() => import("./look-choice").then((m) => m.LookChoice),
	{
		// Its four lists: two rows on a phone, one from `sm`.
		loading: () => <div className="h-24 min-w-0 basis-full sm:h-11" />,
		ssr: false,
	}
);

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
	const searching = address.item !== "" || (kind === "tf2" && hasLook(address));
	const clear = (
		<Button
			onClick={() => goTo({ ...ANY_LOOK, item: "", side: "any" }, "replace")}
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
				<div className="flex min-w-0 flex-1 basis-56">
					<ListSearchBox
						label="Search trades by item"
						max={MAX_ITEM_SEARCH}
						onChange={(item) => goTo({ item }, "replace")}
						placeholder={
							kind === "tf2"
								? "Search items, skins and effects"
								: "Search items"
						}
						remote
						value={address.item}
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
	// In the address, so a refresh and Back keep the list that was open.
	const [{ closed }, goTo] = useOutpostAddress();
	const query = useMyTrades(closed ? "closed" : "live", true);
	return (
		<div className="space-y-4">
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields */}
			<div aria-label="Which trades" className="flex gap-1.5" role="group">
				<Choice
					className={PICK}
					on={!closed}
					onClick={() => goTo({ closed: false })}
				>
					Open
				</Choice>
				<Choice
					className={PICK}
					on={closed}
					onClick={() => goTo({ closed: true })}
				>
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
	usePageTitle(
		address.trade ? "A trade on the Outpost" : OUTPOST_PAGES[show].title
	);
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
	const every: readonly { id: OutpostShow; name: string; on: boolean }[] = [
		{ id: "open", name: "Open trades", on: true },
		{
			id: "bookmarks",
			name: `Bookmarks ${bookmarks.count}`,
			// A list with nothing in it gets no entry.
			on: bookmarks.count > 0 || show === "bookmarks",
		},
		{ id: "mine", name: "My trades", on: meId !== null },
	];
	const lists = every.filter((list) => list.on);
	// Signed out the open trades are the only list: nothing to choose, except
	// as the way back from one trade.
	const showLists =
		me === undefined || lists.length > 1 || Boolean(address.trade);
	const listed = !address.trade && (show === "open" || show === "mine");

	return (
		<section aria-label="The Outpost" className="space-y-4">
			<PageHeader
				actions={show === "post" && !address.trade ? null : post}
				className="pb-0"
				description="Trade Titan and TF2 items with other players: say what you have and what you want, then swap item for item."
				title="The Outpost"
			/>
			{showLists ? (
				<nav aria-label="Outpost lists" className="flex flex-wrap gap-1.5">
					{lists.map((list) => (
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
			) : null}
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
				render={<a href={steamSignInUrl(OUTPOST_PAGES.post.path)} />}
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
