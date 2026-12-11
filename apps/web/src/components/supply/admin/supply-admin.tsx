"use client";

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";

import { OffersTable } from "./offers-table";
import { OrdersQueue } from "./orders-queue";

/** /admin/supply: the offers Titan sells and the orders players placed. */
export function SupplyAdmin({ isRoot }: { isRoot: boolean }) {
	return (
		<Tabs defaultValue="offers">
			<TabsList>
				<TabsTrigger value="offers">Offers</TabsTrigger>
				<TabsTrigger value="orders">Order queue</TabsTrigger>
			</TabsList>
			<TabsContent className="pt-4" value="offers">
				<OffersTable isRoot={isRoot} />
			</TabsContent>
			<TabsContent className="pt-4" value="orders">
				<OrdersQueue />
			</TabsContent>
		</Tabs>
	);
}
