"use client";

// "12 Following · 34 Followers" under a profile's name (like X). Each count
// opens its list, unless the profile is private to the viewer.
import type { FollowCounts, FollowListKind } from "@hype/contracts/follows";
import dynamic from "next/dynamic";
import { useState } from "react";

import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { Num } from "@/components/core/num";

import { useFollowCounts } from "./follow-queries";

// The lists open on a tap, so the dialog loads as its own chunk, and only
// once a list is first opened: a closed dialog rendered on the server would
// still pull the chunk into the profile's first load.
const loadListDialog = () => import("./follow-list-dialog");
const FollowListDialog = dynamic(
	() => loadListDialog().then((m) => m.FollowListDialog),
	{ ssr: false }
);
const preloadListDialog = preloadChunk(loadListDialog);

function Count({
	count,
	label,
	onOpen,
}: {
	count: number;
	label: string;
	onOpen?: () => void;
}) {
	const text = (
		<>
			{/* 12.3K from 10,000 up; Num puts the exact count in the tooltip. */}
			<span className="font-bold text-foreground tabular-nums">
				<Num value={count} />
			</span>{" "}
			{label}
		</>
	);
	if (!onOpen) {
		return <span>{text}</span>;
	}
	return (
		<button
			className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			onClick={onOpen}
			onFocus={preloadListDialog}
			onPointerEnter={preloadListDialog}
			type="button"
		>
			{text}
		</button>
	);
}

export function FollowCountsLine({
	steamId,
	name,
	initial,
	listable,
}: {
	steamId: string;
	name: string;
	/** Counts rendered on the server, so the line does not pop in. */
	initial?: FollowCounts;
	/** False for a profile the viewer may not see: counts only, no lists. */
	listable: boolean;
}) {
	const counts = useFollowCounts(steamId, initial);
	const [kind, setKind] = useState<FollowListKind | null>(null);
	const mounted = useOpenedOnce(kind !== null);
	if (!counts.data) {
		return null;
	}
	const { followers, following } = counts.data;
	const open = (next: FollowListKind) =>
		listable ? () => setKind(next) : undefined;
	return (
		<div className="flex flex-wrap gap-x-5 text-muted-foreground text-sm">
			<Count count={following} label="Following" onOpen={open("following")} />
			<Count
				count={followers}
				label={followers === 1 ? "Follower" : "Followers"}
				onOpen={open("followers")}
			/>
			{listable && mounted ? (
				<FollowListDialog
					kind={kind}
					name={name}
					onKindChange={setKind}
					steamId={steamId}
				/>
			) : null}
		</div>
	);
}
