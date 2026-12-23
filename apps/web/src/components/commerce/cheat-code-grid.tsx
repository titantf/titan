"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryView } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { SAMPLE_GIFT_SHOP } from "./commerce-sample";
import { useAttemptKeys, useInvalidateCommerce } from "./hooks";
import { ItemCard } from "./item-card";
import { ITEM_TILES } from "./item-tiles";
import type { GiftShop, PurchaseResult } from "./types";
import { toastError } from "./use-api-error";

/** /bank Cheat Codes tab (the old Supply Store "Cheat Codes" link): bought with gems, used in game. */
export function CheatCodeGrid() {
	const { data: me } = useMe();
	const invalidate = useInvalidateCommerce();
	const attempts = useAttemptKeys();
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<GiftShop>("/api/commerce/gifts"),
		queryKey: ["commerce", "gifts"],
	});
	const buy = useMutation({
		mutationFn: (itemId: string) =>
			api.post<PurchaseResult>(
				"/api/commerce/cheatcodes/buy",
				{ itemId },
				{ idempotencyKey: attempts.keyFor(`cheatcode:${itemId}`) }
			),
		onError: (e, itemId) => {
			attempts.settle(`cheatcode:${itemId}`, e);
			toastError(e);
		},
		onSuccess: async (res, itemId) => {
			toast.success(
				`${plainText(res.items[0]?.name ?? "Cheat code")} added to your inventory`,
				{ description: "Use this in game from your inventory." }
			);
			attempts.done(`cheatcode:${itemId}`);
			await invalidate();
		},
	});
	const gems = me?.balances.gems ?? 0;
	return (
		<QueryView
			data={data}
			empty={
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No cheat codes</EmptyTitle>
						<EmptyDescription>Check back later.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={error}
			errorTitle="Couldn't load cheat codes"
			isEmpty={(shop) => shop.cheatcodes.length === 0}
			label="Loading cheat codes"
			onRetry={() => refetch()}
			sample={SAMPLE_GIFT_SHOP}
		>
			{(shop) => (
				<div className="space-y-3">
					<p className="text-muted-foreground text-sm">
						A cheat code switches on a fun effect for a while when you use it in
						game from your inventory. Personal codes change only how you look or
						sound; shared codes give everyone on the server the same effect.
					</p>
					<div className={ITEM_TILES}>
						{shop.cheatcodes.map((item) => (
							<ItemCard
								footer={
									<Button
										className="w-full"
										disabled={!me || gems < item.price || buy.isPending}
										onClick={() => buy.mutate(item.id)}
										size="sm"
										variant="secondary"
									>
										<CurrencyAmount amount={item.price} currency="gems" />
									</Button>
								}
								item={item}
								key={item.id}
							/>
						))}
					</div>
				</div>
			)}
		</QueryView>
	);
}
