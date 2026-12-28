"use client";

import type { ComponentType } from "react";

import {
	SuggestSkeleton,
	VoteSkeleton,
	WeaponSkeleton,
} from "@/components/balance/dialog-skeletons";

import type { DialogRoute } from "./routes";
import {
	AuctionShape,
	BundleShape,
	CalendarShape,
	CatalogItemShape,
	CoinflipShape,
	ContractShape,
	GiveawayShape,
	ItemHistoryShape,
	MissionRunShape,
	PostShape,
	RecordShape,
	RowsShape,
	SubmissionShape,
	TradePostShape,
	VoteShape,
} from "./shapes";

interface DialogLook {
	/** The page's shape while it loads. */
	Skeleton: ComponentType;
	/** What kind of page it is; its own title is in the page. */
	title: string;
	/** On a desktop; a phone has the drawer. */
	width: string;
}

const WIDE = "sm:max-w-5xl";

/** One column to read. */
const TEXT = "sm:max-w-3xl";
/**
 * As narrow as the feed, and its rows reach the edge (post-inset.ts); with the
 * author's Insights beside it (`data-post-wide`) as wide as the others.
 */
const POST =
	"sm:max-w-2xl md:[--dialog-inset:1rem] xl:has-data-post-wide:max-w-5xl xl:has-data-post-wide:[--dialog-inset:1.5rem]";

export const DIALOG_LOOKS: Record<DialogRoute, DialogLook> = {
	"/admin/applications/[id]": {
		Skeleton: RecordShape,
		title: "Application",
		width: WIDE,
	},
	"/admin/bug-reports/[number]": {
		Skeleton: RecordShape,
		title: "Bug report",
		width: WIDE,
	},
	"/admin/commerce/orders/[userId]": {
		Skeleton: RowsShape,
		title: "Player orders",
		width: WIDE,
	},
	"/admin/servers/maps/requests/[number]": {
		Skeleton: RecordShape,
		title: "Map request",
		width: WIDE,
	},
	"/admin/sponsorships/orders/[number]": {
		Skeleton: RecordShape,
		title: "Server order",
		width: WIDE,
	},
	"/admin/titanium/requests/[number]": {
		Skeleton: RecordShape,
		title: "Titanium request",
		width: WIDE,
	},
	"/activity/[id]": {
		Skeleton: PostShape,
		title: "Post",
		width: POST,
	},
	"/arcade/coinflips/[number]": {
		Skeleton: CoinflipShape,
		title: "Coinflip",
		width: TEXT,
	},
	"/arcade/giveaways/[id]": {
		Skeleton: GiveawayShape,
		title: "Giveaway",
		width: WIDE,
	},
	"/calendar/[id]": {
		Skeleton: CalendarShape,
		title: "Calendar",
		width: TEXT,
	},
	"/forum/votes/[id]": {
		Skeleton: VoteShape,
		title: "Vote",
		width: WIDE,
	},
	"/item/[serial]": {
		Skeleton: ItemHistoryShape,
		title: "Item history",
		width: WIDE,
	},
	"/items/[slug]": {
		Skeleton: CatalogItemShape,
		title: "Item",
		width: WIDE,
	},
	"/market/auctions/[id]": {
		Skeleton: AuctionShape,
		title: "Auction",
		width: WIDE,
	},
	"/market/posts/[id]": {
		Skeleton: TradePostShape,
		title: "Trade post",
		width: WIDE,
	},
	"/missions/run/[id]": {
		Skeleton: MissionRunShape,
		title: "MvM run",
		width: WIDE,
	},
	"/shop/bundles/[slug]": {
		Skeleton: BundleShape,
		title: "Bundle",
		width: WIDE,
	},
	"/workshop/[id]": {
		Skeleton: SubmissionShape,
		title: "Workshop",
		width: WIDE,
	},
	"/workshop/balance/[id]": {
		Skeleton: VoteSkeleton,
		title: "Vote",
		width: WIDE,
	},
	"/workshop/balance/[id]/edit": {
		Skeleton: SuggestSkeleton,
		title: "Vote",
		width: WIDE,
	},
	"/workshop/balance/new/[[...pick]]": {
		Skeleton: SuggestSkeleton,
		title: "New vote",
		width: WIDE,
	},
	"/workshop/balance/weapon/[list]/[id]": {
		Skeleton: WeaponSkeleton,
		title: "Weapon",
		width: WIDE,
	},
	"/workshop/contracts/[id]": {
		Skeleton: ContractShape,
		title: "Contract",
		width: WIDE,
	},
};
