"use client";

// "Friends' wishlists" in the gift shop (#4987): a friend with a birthday as
// one wide warm card, the others two in a row.
import type { FriendWishlists } from "@hype/contracts/wishlist";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { CakeIcon, GiftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { ItemPicture } from "@/components/items/item-picture";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { QueryError } from "@/components/site/query-state";
import { profileHref } from "@/config/profile-pages";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { WISHLIST_KEY } from "./use-wishlist";
import { QUALITY_TINT, qualityVar } from "./wish-parts";

/** How many show before "Show all". */
const SHOWN = 6;

type Friend = FriendWishlists["friends"][number];

const listHref = ({ player }: Friend) =>
	profileHref(player.steamId, "wishlist") as Route;

function Wishes({ friend }: { friend: Friend }) {
	return (
		<p className="text-muted-foreground text-sm">
			{countLabel(friend.count, "wish", "wishes")}
			{friend.canGive > 0 ? (
				<>
					,{" "}
					<span className="whitespace-nowrap font-semibold text-success">
						you have {friend.canGive}
					</span>
				</>
			) : null}
		</p>
	);
}

/** The top of the list, each item on the colour of its quality. */
function Pictures({
	className,
	friend,
}: {
	className?: string;
	friend: Friend;
}) {
	return (
		<ul
			aria-label="Most wanted"
			className={cn("grid grid-cols-4 gap-1.5", className)}
		>
			{friend.items.map((item) => (
				<li
					className={cn(
						"flex aspect-square items-center justify-center overflow-hidden rounded-lg",
						QUALITY_TINT
					)}
					key={item.id}
					style={qualityVar(item.quality)}
				>
					<ItemPicture
						className="p-2"
						item={{ ...item, itemId: item.id }}
						size={112}
						sizes="(min-width: 768px) 112px, 22vw"
					/>
				</li>
			))}
		</ul>
	);
}

function BirthdayCard({ friend }: { friend: Friend }) {
	const { birthday, player } = friend;
	return (
		<li className="flex flex-col gap-4 rounded-xl bg-amber-500/15 p-4 md:col-span-2 md:flex-row md:flex-wrap md:items-center lg:flex-nowrap">
			{/* Room for a name of one long word; the pictures take what is left. */}
			<div className="flex min-w-0 flex-1 items-center gap-4 md:min-w-85">
				<PlayerPicture className="size-19" player={player} />
				<div className="min-w-0 space-y-1">
					<span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-500 px-2 py-0.5 font-medium text-black text-xs">
						<CakeIcon aria-hidden="true" className="size-3" />
						{birthday?.today ? "Birthday today" : "Birthday this week"}
					</span>
					<h3 className="break-words font-display font-extrabold text-2xl uppercase leading-tight">
						{player.name}
					</h3>
					<PlayerLevel steamId={player.steamId} />
					<Wishes friend={friend} />
				</div>
			</div>
			<Pictures
				className="md:min-w-0 md:max-w-118 md:grow md:basis-48"
				friend={friend}
			/>
			<Button
				className="max-lg:w-full max-md:h-11"
				nativeButton={false}
				render={<Link href={listHref(friend)} />}
			>
				<GiftIcon />
				Pick a gift
			</Button>
		</li>
	);
}

function FriendCard({ friend }: { friend: Friend }) {
	const { player } = friend;
	return (
		<li className="space-y-3 rounded-xl bg-tint p-4">
			<div className="flex items-center gap-3">
				<PlayerPicture className="size-11" player={player} />
				<div className="min-w-0 flex-1">
					<div className="flex min-w-0 items-center gap-1.5">
						<h3 className="truncate font-medium text-sm">{player.name}</h3>
						<PlayerLevel brief steamId={player.steamId} />
					</div>
					<Wishes friend={friend} />
				</div>
				<Button
					aria-label={`See the wishlist of ${player.name}`}
					className="max-md:h-11"
					nativeButton={false}
					render={<Link href={listHref(friend)} />}
					variant="secondary"
				>
					See wishlist
				</Button>
			</div>
			<Pictures friend={friend} />
		</li>
	);
}

/** Nothing while no friend has something on their list; a failed load says so. */
export function FriendsWishlists({
	initial,
}: {
	/** What the server read, so the shop below does not move. */
	initial?: FriendWishlists;
}) {
	const { data: me } = useMe();
	// Kept for the way back from the list of a friend further down (#5610).
	const [{ all }, setShown] = useSessionDraft("titan:friends-wishlists", {
		all: false,
	});
	const { data, error, refetch } = useQuery({
		enabled: Boolean(me),
		initialData: initial,
		queryFn: () => api.get<FriendWishlists>("/api/commerce/wishlist/friends"),
		queryKey: [...WISHLIST_KEY, "friends"],
		staleTime: 60_000,
	});
	if (me && error && !data) {
		return (
			<QueryError
				error={error}
				onRetry={refetch}
				title="Couldn't load your friends' wishlists"
			/>
		);
	}
	const friends = data?.friends ?? [];
	if (friends.length === 0) {
		return null;
	}
	return (
		<section className="space-y-3">
			<h2 className="font-semibold">Friends' wishlists</h2>
			<ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
				{(all ? friends : friends.slice(0, SHOWN)).map((friend) =>
					friend.birthday ? (
						<BirthdayCard friend={friend} key={friend.player.steamId} />
					) : (
						<FriendCard friend={friend} key={friend.player.steamId} />
					)
				)}
			</ul>
			{all || friends.length <= SHOWN ? null : (
				<Button
					className="max-md:h-11 max-md:w-full"
					onClick={() => setShown({ all: true })}
					variant="ghost"
				>
					Show all {friends.length}
				</Button>
			)}
		</section>
	);
}
