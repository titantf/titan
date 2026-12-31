"use client";

import type { ShopSeasonal } from "@hype/contracts/shop-seasonal";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import Link from "next/link";
import { useState } from "react";

import { useEquipDialog } from "@/components/inventory/equip-button";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { WishButton } from "@/components/wishlist/wish-button";

import { SAMPLE_SHOP_ITEMS } from "../commerce-sample";
import { ItemCard } from "../item-card";
import { ITEM_TILES } from "../item-tiles";
import { ShopDialogs } from "../shop-dialogs";
import { CartButton, TileFooter } from "../shop-grid";
import { EndsIn } from "./ends-in";
import { useSeasonal } from "./use-seasonal";

/** A phone's first row: its pictures load first, as in the shop's grid. */
const FIRST_ROW = 2;

/** Layout only, never shown (see commerce-sample.ts). */
const SAMPLE: ShopSeasonal = {
	items: SAMPLE_SHOP_ITEMS.map((item) => ({
		...item,
		levelRange: null,
		parentId: null,
		saleRules: {
			endsAt: "2099-01-03T04:00:00.000Z",
			left: null,
			limit: null,
			plusOnly: false,
			startsAt: null,
		},
		typeExplanation: null,
	})),
	now: "2099-01-01T00:00:00.000Z",
};

/** /shop/seasonal: every item on sale until a set moment (#312). */
export function SeasonalView({ initial }: { initial?: ShopSeasonal }) {
	const { onEnd, query } = useSeasonal(initial);
	const [inspect, setInspect] = useState<string | null>(null);
	const [look, setLook] = useState<string | null>(null);
	const equipDialog = useEquipDialog();
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				actions={<CartButton />}
				description="Items the shop sells for a limited time. When the time is up, they leave the shop."
				title="Seasonal"
			/>
			{equipDialog.layer}
			<QueryView
				data={query.data}
				empty={
					<Empty className="bg-tint">
						<EmptyHeader>
							<EmptyTitle>No seasonal items right now</EmptyTitle>
							<EmptyDescription>
								The shop has plenty of other items.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button nativeButton={false} render={<Link href="/shop" />}>
								Open the shop
							</Button>
						</EmptyContent>
					</Empty>
				}
				error={query.error}
				errorTitle="Couldn't load the seasonal items"
				isEmpty={(shown) => shown.items.length === 0}
				label="Loading the seasonal items"
				loading={query.isPending}
				onRetry={() => query.refetch()}
				sample={SAMPLE}
			>
				{(shown) => (
					<div className={ITEM_TILES}>
						{shown.items.map((item, index) => (
							<ItemCard
								corner={
									<WishButton
										className="bg-background/70 backdrop-blur-sm"
										itemId={item.id}
									/>
								}
								footer={
									<div className="grid gap-1.5">
										<p className="px-0.5 text-muted-foreground text-xs">
											<EndsIn
												now={shown.now}
												onEnd={onEnd}
												rules={item.saleRules}
											/>
										</p>
										<TileFooter item={item} onEquip={equipDialog.equip} />
									</div>
								}
								item={item}
								key={item.id}
								onInspect={() => setInspect(item.id)}
								priority={index < FIRST_ROW}
							/>
						))}
					</div>
				)}
			</QueryView>
			<ShopDialogs
				inspect={inspect}
				look={look}
				onInspect={setInspect}
				onLook={setLook}
			/>
		</PageContainer>
	);
}
