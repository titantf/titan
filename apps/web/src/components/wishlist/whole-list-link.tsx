"use client";

import Link from "next/link";

import { useHydrated } from "@/hooks/use-hydrated";

import { useWishIds } from "./use-wishlist";

/**
 * Under the shop's Wishlist chip, which shows what the shop sells now: the way
 * to all of the list (#4987).
 */
export function WholeListLink() {
	const wishes = useWishIds();
	// The chips can have the answer before this hydrates, see WishButton.
	const count = useHydrated() ? wishes.data?.ids.length : undefined;
	return (
		<p className="text-muted-foreground text-sm">
			These are the ones the shop sells now.{" "}
			<Link
				className="inline-flex items-center font-medium text-foreground underline underline-offset-2 max-md:min-h-11"
				href="/wishlist"
			>
				See your whole wishlist{count ? ` (${count})` : null}
			</Link>
		</p>
	);
}
