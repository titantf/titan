"use client";

// The wishlist in a collection book (#4987): your own hearts, or what you can
// give a friend. The tiles sit deep in the book, so they read it from here.
import type { InventoryOwner } from "@hype/contracts/inventory";
import type { BookGaps } from "@hype/contracts/wishlist";
import { useQuery } from "@tanstack/react-query";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

import { BookWishWindows, preloadWishWindows } from "./book-wish-windows";
import type { BookWishes } from "./book-wishes";
import { useWishIds, WISHLIST_KEY } from "./use-wishlist";
import type { WishAct } from "./wish-windows";

const BookWishesContext = createContext<BookWishes | null>(null);

/** Null where the wishlist has nothing to say: signed out, or no friend. */
export const useBookWishes = () => useContext(BookWishesContext);

function OwnBook({ children }: { children: ReactNode }) {
	const { data } = useWishIds();
	const wishes = useMemo(
		(): BookWishes | null =>
			data
				? {
						ids: new Set(data.ids),
						kind: "own",
						left: Math.max(0, data.max - data.ids.length),
					}
				: null,
		[data]
	);
	return <BookWishesContext value={wishes}>{children}</BookWishesContext>;
}

function OtherBook({
	children,
	owner,
}: {
	children: ReactNode;
	owner: InventoryOwner;
}) {
	const { data: me } = useMe();
	const [act, setAct] = useState<WishAct | null>(null);
	const { avatar, name, steamId } = owner;
	// An extra of the page: when it can't be read, the book is still whole.
	const { data } = useQuery({
		enabled: Boolean(me) && !owner.privateInventory,
		queryFn: () =>
			api.get<BookGaps>(`/api/commerce/wishlist/players/${steamId}/gaps`),
		queryKey: [...WISHLIST_KEY, "gaps", steamId],
	});
	const wishes = useMemo(
		(): BookWishes | null =>
			data && data.gaps.length > 0
				? {
						gaps: new Map(data.gaps.map((gap) => [gap.itemId, gap])),
						kind: "friend",
						onAct: setAct,
					}
				: null,
		[data]
	);
	useEffect(() => {
		if (wishes) {
			preloadWishWindows();
		}
	}, [wishes]);
	return (
		<BookWishesContext value={wishes}>
			{children}
			{data ? (
				<BookWishWindows
					act={act}
					onAct={setAct}
					player={{ avatar, id: data.playerId, name, steamId }}
				/>
			) : null}
		</BookWishesContext>
	);
}

export function BookWishesProvider({
	children,
	owner,
}: {
	children: ReactNode;
	owner: InventoryOwner;
}) {
	return owner.isOwner ? (
		<OwnBook>{children}</OwnBook>
	) : (
		<OtherBook owner={owner}>{children}</OtherBook>
	);
}
