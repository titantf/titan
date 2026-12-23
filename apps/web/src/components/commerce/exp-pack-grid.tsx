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
import { useRef } from "react";
import { GemsIcon } from "@/components/core/currency-icon";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { Num } from "@/components/core/num";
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

/** gems.php EXP Packs tab (buy_exppack.php). */
export function ExpPackGrid() {
	const { data: me } = useMe();
	const invalidate = useInvalidateCommerce();
	const attempts = useAttemptKeys();
	const moment = usePurchaseMoment();
	// The pack's button that was pressed: the moment starts there.
	const buyButton = useRef<HTMLElement | null>(null);
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<GiftShop>("/api/commerce/gifts"),
		queryKey: ["commerce", "gifts"],
	});
	const buy = useMutation({
		mutationFn: (itemId: string) =>
			api.post<PurchaseResult>(
				"/api/commerce/exppacks/buy",
				{ itemId },
				{ idempotencyKey: attempts.keyFor(`exppack:${itemId}`) }
			),
		onError: (e, itemId) => {
			attempts.settle(`exppack:${itemId}`, e);
			toastError(e);
		},
		onSuccess: async (res, itemId) => {
			moment.celebrate({
				from: buyButton.current,
				label: `Bought: ${plainText(res.items[0]?.name ?? "EXP pack")}`,
			});
			toast.success(
				`${plainText(res.items[0]?.name ?? "EXP pack")} added to your inventory`
			);
			attempts.done(`exppack:${itemId}`);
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
						<EmptyTitle>No EXP packs</EmptyTitle>
						<EmptyDescription>Check back later.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={error}
			errorTitle="Couldn't load EXP packs"
			isEmpty={(shop) => shop.exppacks.length === 0}
			label="Loading EXP packs"
			onRetry={() => refetch()}
			sample={SAMPLE_GIFT_SHOP}
		>
			{(shop) => (
				<div className={ITEM_TILES}>
					{moment.layer}
					{/* On sale (#311) the card shows the % OFF ribbon (ItemCard)
					    and the button the sale price, the full price struck through. */}
					{shop.exppacks.map((item) => (
						<ItemCard
							footer={
								<Button
									className="w-full"
									disabled={!me || gems < item.salePrice || buy.isPending}
									onClick={(e) => {
										buyButton.current = e.currentTarget;
										buy.mutate(item.id);
									}}
									size="sm"
									variant="secondary"
								>
									<GemsIcon className="size-3.5" />
									{item.salePrice < item.price ? (
										<>
											<s className="text-muted-foreground">
												<span className="sr-only">Was </span>
												<Num value={item.price} />
											</s>
											<span className="sr-only">, now </span>
										</>
									) : null}
									<Num value={item.salePrice} />
									<span className="sr-only"> gems</span>
								</Button>
							}
							item={item}
							key={item.id}
						/>
					))}
				</div>
			)}
		</QueryView>
	);
}
