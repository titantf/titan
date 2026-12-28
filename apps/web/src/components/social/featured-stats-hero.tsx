"use client";

// The profile hero's featured stats (#963): up to six tiles under the name,
// two or three a row on a phone. On your own profile a button opens the
// picker. Nothing is drawn when there are no tiles (a private profile).
import type { FeaturedStatsView } from "@hype/contracts/featured-stats";
import { Button } from "@hype/ui/components/button";
import { PencilIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import {
	FeaturedStatTiles,
	useFeaturedStats,
} from "@/components/social/featured-stats";

/** Loaded on first open: other players never need it. */
const FeaturedStatsPicker = dynamic(
	() => import("./featured-stats-picker").then((m) => m.FeaturedStatsPicker),
	{ ssr: false }
);

export function FeaturedStatsHero({
	initial,
	own,
	steamId,
}: {
	/** Read with the page on the server, so the tiles are in the first paint. */
	initial: FeaturedStatsView | null;
	/** Your own profile: the edit button. */
	own: boolean;
	steamId: string;
}) {
	const { data } = useFeaturedStats(steamId, initial);
	const [open, setOpen] = useState(false);
	const [opened, setOpened] = useState(false);
	const tiles = data?.tiles ?? [];
	const bare = tiles.length === 0;
	if (bare && !own) {
		return null;
	}
	return (
		// The slot is how a profile's own layout moves the row
		// (flair-theme-parts.css).
		<div className="flex max-w-4xl items-start gap-2" data-slot="profile-stats">
			<FeaturedStatTiles
				className="min-w-0 flex-1 grid-cols-2 lg:grid-cols-6 min-[400px]:grid-cols-3"
				steamId={steamId}
				tiles={tiles}
			/>
			{own ? (
				<Button
					aria-label={bare ? undefined : "Edit featured stats"}
					className={bare ? undefined : "mt-1.5"}
					onClick={() => {
						setOpened(true);
						setOpen(true);
					}}
					size={bare ? "sm" : "icon-sm"}
					title="Edit featured stats"
					variant={bare ? "outline" : "ghost"}
				>
					<PencilIcon />
					{bare ? "Feature your stats" : null}
				</Button>
			) : null}
			{opened ? (
				<FeaturedStatsPicker
					onOpenChange={setOpen}
					open={open}
					steamId={steamId}
				/>
			) : null}
		</div>
	);
}
