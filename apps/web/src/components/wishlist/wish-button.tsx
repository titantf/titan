"use client";

// The heart that puts an item on your wishlist (#4987), the same on every
// item card and in every item window.
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon } from "lucide-react";

import { useHydrated } from "@/hooks/use-hydrated";
import { useMe } from "@/hooks/use-me";
import { toast } from "@/lib/toast";

import { useViewWishlist } from "./use-view-wishlist";
import { useToggleWish, useWishIds } from "./use-wishlist";

interface WishButtonProps {
	className?: string;
	itemId: string;
	withLabel?: boolean;
}

/** Heart toggle. Renders nothing when signed out. */
export function WishButton(props: WishButtonProps) {
	const { data: me } = useMe();
	return me ? <Heart {...props} /> : null;
}

function Heart({ itemId, className, withLabel = false }: WishButtonProps) {
	const wishes = useWishIds();
	// The shop's grid hydrates after the category chips have the answer; React
	// would then keep the server's grey heart, which cannot be pressed (#1931).
	const data = useHydrated() ? wishes.data : undefined;
	const toggle = useToggleWish();
	const viewList = useViewWishlist();
	const on = data?.ids.includes(itemId) ?? false;
	const label = on ? "Remove from wishlist" : "Add to wishlist";
	const text = on ? "On your wishlist" : "Wishlist";
	return (
		<Button
			aria-label={label}
			aria-pressed={on}
			className={cn(on && "text-rose-500 hover:text-rose-600", className)}
			disabled={!data}
			onClick={(e) => {
				e.stopPropagation();
				toggle.mutate(
					{ itemId, on: !on },
					{
						// One message for many hearts in a row; none for taking one off.
						onSuccess: ({ wished }) =>
							wished
								? toast.success("Added to your wishlist", {
										action: viewList,
										id: "wishlist-heart",
									})
								: toast.dismiss("wishlist-heart"),
					}
				);
			}}
			size={withLabel ? "sm" : "icon-sm"}
			title={label}
			variant={withLabel ? "outline" : "ghost"}
		>
			<HeartIcon className={cn(on && "fill-current")} />
			{withLabel ? text : null}
		</Button>
	);
}
