"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowBigDownIcon, ArrowBigUpIcon, LibraryIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";
import { countLabel } from "@/lib/format";
import { toastSignedOut } from "@/lib/signed-out";

import { FavouriteButton } from "./favourite-button";
import type { WorkshopDetail } from "./types";
import { useVote } from "./vote-control";

/** Loaded when first opened. */
const AddToCollectionDialog = dynamic(
	() => import("./add-to-collection").then((m) => m.AddToCollectionDialog),
	{ ssr: false }
);

/** Share of upvotes as a bar, with the numbers written out next to it. */
function Approval({ up, down }: { up: number; down: number }) {
	const total = up + down;
	if (total === 0) {
		return (
			<p className="text-muted-foreground text-sm">
				No votes yet. The first one sets the score.
			</p>
		);
	}
	const share = Math.round((up / total) * 100);
	return (
		<div className="space-y-1.5">
			<div
				aria-hidden="true"
				className="flex h-2 overflow-hidden rounded-full bg-destructive/30"
			>
				<div className="bg-success" style={{ width: `${share}%` }} />
			</div>
			<p className="text-muted-foreground text-sm tabular-nums">
				{countLabel(up, "upvote")}, {countLabel(down, "downvote")} ({share}% up)
			</p>
		</div>
	);
}

function AddToCollection({ detail }: { detail: WorkshopDetail }) {
	const { data: me } = useMe();
	const [open, setOpen] = useState(false);
	const { id, result, title } = detail.submission;
	return (
		<>
			<Button
				onClick={() => {
					if (me) {
						setOpen(true);
					} else {
						toastSignedOut();
					}
				}}
				variant="outline"
			>
				<LibraryIcon />
				Add to collection
			</Button>
			{open ? (
				<AddToCollectionDialog
					closed={result === "closed" || result === "closed_mod"}
					onOpenChange={setOpen}
					open
					submissionId={id}
					title={title}
				/>
			) : null}
		</>
	);
}

/** "In N collections" with the most favourited public ones. */
function InCollections({ detail }: { detail: WorkshopDetail }) {
	const { count, top } = detail.collections;
	if (count === 0) {
		return null;
	}
	return (
		<p className="text-sm">
			<span className="text-muted-foreground">
				In {countLabel(count, "collection")}:{" "}
			</span>
			{top.map((collection, index) => (
				<span key={collection.id}>
					{index > 0 ? ", " : ""}
					<Link
						className="font-medium underline-offset-4 hover:underline"
						href={`/workshop/collections/${collection.id}` as Route}
					>
						{collection.title}
					</Link>
					<span className="text-muted-foreground">
						{" "}
						by {collection.author.name}
					</span>
				</span>
			))}
			{count > top.length ? (
				<span className="text-muted-foreground">
					{" "}
					and <Num value={count - top.length} /> more
				</span>
			) : null}
		</p>
	);
}

/**
 * The vote, favourite and collection block of a submission page: the score
 * in the display face, Upvote and Downvote with their counts, Favourite,
 * Add to collection and the collections that already hold it.
 */
export function SubmissionSocialPanel({ detail }: { detail: WorkshopDetail }) {
	const { data: me } = useMe();
	const { submission } = detail;
	const own = me?.user.id === submission.author.id;
	// Staff have decided on the others; a vote on those still counts.
	const isOpen =
		submission.result === "pending" || submission.result === "changes";
	const { cast, state } = useVote(submission.id, {
		downvotes: detail.downvotes,
		myVote: detail.myVote,
		upvotes: detail.upvotes,
	});
	const score = state.upvotes - state.downvotes;
	return (
		<section
			aria-labelledby="submission-vote-title"
			className="space-y-4 rounded-xl bg-card p-4"
		>
			<h2 className="font-medium text-sm" id="submission-vote-title">
				{isOpen
					? "Should this be accepted into titan.tf?"
					: "Do you like this submission?"}
			</h2>
			<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
				<p
					className={cn(
						"font-display font-extrabold text-5xl tabular-nums leading-none",
						state.myVote === 1 && "text-success",
						state.myVote === -1 && "text-destructive"
					)}
				>
					<Num value={score} />
					<span className="ml-2 font-medium font-sans text-muted-foreground text-sm normal-case">
						{score === 1 || score === -1 ? "point" : "points"}
					</span>
				</p>
				<div className="flex flex-wrap gap-2">
					<Button
						aria-pressed={state.myVote === 1}
						className="aria-pressed:bg-success/15 aria-pressed:text-success"
						disabled={own}
						onClick={() => cast(1)}
						variant="outline"
					>
						<ArrowBigUpIcon
							className={cn(state.myVote === 1 && "fill-current")}
						/>
						{state.myVote === 1 ? "Upvoted" : "Upvote"}
					</Button>
					<Button
						aria-pressed={state.myVote === -1}
						className="aria-pressed:bg-destructive/15 aria-pressed:text-destructive"
						disabled={own}
						onClick={() => cast(-1)}
						variant="outline"
					>
						<ArrowBigDownIcon
							className={cn(state.myVote === -1 && "fill-current")}
						/>
						{state.myVote === -1 ? "Downvoted" : "Downvote"}
					</Button>
				</div>
			</div>
			<Approval down={state.downvotes} up={state.upvotes} />
			{own ? (
				<p className="text-muted-foreground text-sm">
					This is your submission, so you cannot vote on it.
				</p>
			) : null}
			{me ? null : <SteamSignInButton label="Sign in with Steam to vote" />}
			<div className="flex flex-wrap gap-2">
				<FavouriteButton
					endpoint={`/api/workshop/submissions/${submission.id}/favourite`}
					initialCount={detail.favouriteCount}
					initialFavourited={detail.myFavourite}
					what={submission.title}
				/>
				<AddToCollection detail={detail} />
			</div>
			<InCollections detail={detail} />
		</section>
	);
}
