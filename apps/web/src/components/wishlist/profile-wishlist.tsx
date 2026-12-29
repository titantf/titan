"use client";

// The Wishlist tab of a profile (#4987): your own list to arrange, another
// player's to give from.
import { useMe } from "@/hooks/use-me";

import { OwnWishlist } from "./own-wishlist";
import { PlayerWishlist } from "./player-wishlist";
import { WishSkeleton } from "./wish-frame";
import type { WishPlayer } from "./wish-list";

export function ProfileWishlist(player: Omit<WishPlayer, "id">) {
	const { data: me, isPending } = useMe();
	if (isPending) {
		return <WishSkeleton />;
	}
	return me?.profile?.steamId === player.steamId ? (
		<OwnWishlist steamId={player.steamId} />
	) : (
		<PlayerWishlist key={player.steamId} {...player} />
	);
}
