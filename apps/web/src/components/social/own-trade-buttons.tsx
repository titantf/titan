"use client";

import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useInvalidateInventory } from "@/components/inventory/hooks";

/* Each form is a chunk of its own, loaded on first open. */
const PostTradeDialog = dynamic(
	() =>
		import("@/components/tf2/outpost/post-trade-dialog").then(
			(m) => m.PostTradeDialog
		),
	{ ssr: false }
);
const SellItemDialog = dynamic(
	() =>
		import("@/components/market/sell-item-dialog").then(
			(m) => m.SellItemDialog
		),
	{ ssr: false }
);

/** Post a trade or sell an item from your own Trades tab (#1525). */
export function OwnTradeButtons({ steamId }: { steamId: string }) {
	const [posting, setPosting] = useState(false);
	const [selling, setSelling] = useState(false);
	const postMounted = useOpenedOnce(posting);
	const sellMounted = useOpenedOnce(selling);
	const client = useQueryClient();
	const invalidate = useInvalidateInventory();
	return (
		<>
			<Button onClick={() => setPosting(true)} size="sm">
				Post a trade
			</Button>
			<Button onClick={() => setSelling(true)} size="sm" variant="secondary">
				Sell on the Market
			</Button>
			{postMounted ? (
				<PostTradeDialog onOpenChange={setPosting} open={posting} />
			) : null}
			{sellMounted ? (
				<SellItemDialog
					onListed={() => {
						Promise.all([
							client.invalidateQueries({
								queryKey: ["social", "profile-trades", steamId],
							}),
							invalidate(),
						]).catch(() => undefined);
					}}
					onOpenChange={setSelling}
					open={selling}
				/>
			) : null}
		</>
	);
}
