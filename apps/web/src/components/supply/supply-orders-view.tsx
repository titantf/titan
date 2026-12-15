"use client";

import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { PurchasesNav } from "@/components/commerce/purchases-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";

import { MyOrders } from "./my-orders";

const STORE = "/supply" as Route;

/** /supply/orders: every supply order of the signed-in player. */
export function SupplyOrdersView() {
	return (
		<PageContainer className="max-w-3xl">
			<PurchasesNav />
			<PageHeader
				actions={
					<Button
						nativeButton={false}
						render={<Link href={STORE} />}
						variant="outline"
					>
						Supply Store
					</Button>
				}
				description="Orders on the way, arrived, cancelled and refunded. A waiting order can be cancelled for a full refund until it arrives."
				title="Supply orders"
			/>
			<MyOrders
				empty={
					<div className="space-y-3 rounded-xl bg-card p-5">
						<p className="font-medium">No supply orders yet</p>
						<p className="text-muted-foreground text-sm">
							Order a crate in the Supply Store. It is listed here with its
							delivery time, and you can cancel it until it arrives.
						</p>
						<Button nativeButton={false} render={<Link href={STORE} />}>
							Go to the Supply Store
						</Button>
					</div>
				}
			/>
		</PageContainer>
	);
}
