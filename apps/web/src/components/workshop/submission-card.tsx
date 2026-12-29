"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { cn } from "@hype/ui/lib/utils";
import { EllipsisIcon, LibraryIcon, Link2Icon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { useMe } from "@/hooks/use-me";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";

import { DefaultThumbnail } from "./default-thumbnail";
import { FavouriteButton } from "./favourite-button";
import { ON_MEDIA_BADGE, StatusBadge } from "./shared";
import type { WorkshopListItem } from "./types";
import { VoteControl } from "./vote-control";

/** Loaded when first opened: the dialog is not part of every grid's first load. */
const AddToCollectionDialog = dynamic(
	() => import("./add-to-collection").then((m) => m.AddToCollectionDialog),
	{ ssr: false }
);

/** "Add to collection" and "Copy link" behind the card's "More" button. */
function CardMenu({ item }: { item: WorkshopListItem }) {
	const { data: me } = useMe();
	const [adding, setAdding] = useState(false);
	const copy = async () => {
		const url = `${window.location.origin}/workshop/${item.id}`;
		try {
			await navigator.clipboard.writeText(url);
			toast.success("Link copied");
		} catch {
			toast.error("Your browser did not allow copying. Copy the address bar.");
		}
	};
	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label={`More actions for ${item.title}`}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuItem
						onClick={() => {
							if (me) {
								setAdding(true);
							} else {
								toastSignedOut();
							}
						}}
					>
						<LibraryIcon />
						Add to collection
					</DropdownMenuItem>
					<DropdownMenuItem onClick={copy}>
						<Link2Icon />
						Copy link
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			{adding ? (
				<AddToCollectionDialog
					closed={item.result === "closed" || item.result === "closed_mod"}
					onOpenChange={setAdding}
					open
					submissionId={item.id}
					title={item.title}
				/>
			) : null}
		</>
	);
}

/**
 * The workshop card: thumbnail, title, what it is and who made it, then the
 * vote control, the favourite star and a menu. The title link covers the
 * whole card; the controls sit above it, so nothing interactive is nested.
 * `children` adds a row under the controls (a collection owner's tools).
 */
export function SubmissionCard({
	item,
	priority = false,
	note,
	children,
}: {
	item: WorkshopListItem;
	/** First row of a grid: load the thumbnail eagerly. */
	priority?: boolean;
	/** A badge over the thumbnail (e.g. "Hidden from visitors"). */
	note?: ReactNode;
	children?: ReactNode;
}) {
	const { data: me } = useMe();
	const own = me?.user.id === item.author.id;
	return (
		<article className="group relative flex flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong">
			<div className="relative aspect-square bg-muted">
				{item.thumbnail ? (
					// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
					<img
						alt=""
						className="size-full object-cover"
						fetchPriority={priority ? "high" : undefined}
						height={200}
						loading={priority ? "eager" : "lazy"}
						src={item.thumbnail}
						width={200}
					/>
				) : (
					<DefaultThumbnail
						label={
							item.subtitle
								? `${item.type}, ${itemTypeName(item.subtitle)}`
								: item.type
						}
						title={item.title}
					/>
				)}
				<div className="absolute top-2 left-2 flex flex-wrap gap-1">
					{item.result === "pending" ? null : (
						<StatusBadge onMedia result={item.result} />
					)}
					{item.deleted ? (
						<Badge className={ON_MEDIA_BADGE} variant="destructive">
							Deleted
						</Badge>
					) : null}
					{note}
				</div>
			</div>
			<div className="min-w-0 flex-1 space-y-1 px-3 pt-3">
				<h2 className="wrap-anywhere line-clamp-2 font-medium text-sm">
					<Link
						className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring focus-visible:after:ring-inset"
						href={`/workshop/${item.id}` as Route}
					>
						{item.title}
					</Link>
				</h2>
				<p className="wrap-anywhere line-clamp-2 text-muted-foreground text-xs">
					{item.type}
					{item.subtitle ? `, ${itemTypeName(item.subtitle)}` : ""}
				</p>
				<p className="wrap-anywhere line-clamp-2 text-muted-foreground text-xs">
					by {item.author.name}
				</p>
			</div>
			<div
				className={cn(
					"relative z-10 flex flex-wrap items-center justify-between gap-1 p-2",
					// Only the controls take clicks here, the gaps fall through to the card link.
					"pointer-events-none *:pointer-events-auto"
				)}
			>
				<VoteControl
					initial={{
						downvotes: item.downvotes,
						myVote: item.myVote,
						upvotes: item.upvotes,
					}}
					own={own}
					submissionId={item.id}
				/>
				<div className="flex items-center">
					<FavouriteButton
						compact
						endpoint={`/api/workshop/submissions/${item.id}/favourite`}
						initialCount={item.favouriteCount}
						initialFavourited={item.myFavourite}
						what={item.title}
					/>
					<CardMenu item={item} />
				</div>
			</div>
			{children ? (
				<div className="relative z-10 px-2 pb-2">{children}</div>
			) : null}
		</article>
	);
}

/** The responsive grid every list of submission cards uses. */
export function SubmissionGrid({ children }: { children: ReactNode }) {
	return (
		<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
			{children}
		</div>
	);
}
