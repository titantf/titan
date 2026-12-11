"use client";

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";

import { OrdersTab } from "./orders-tab";
import { PaymentsTab } from "./payments-tab";

/** /admin/commerce/key-payments: key payment orders + received-keys ledger. */
export function AdminKeyPayments() {
	return (
		<Tabs defaultValue="orders">
			<TabsList>
				<TabsTrigger value="orders">Orders</TabsTrigger>
				<TabsTrigger value="payments">Payments</TabsTrigger>
			</TabsList>
			<TabsContent className="pt-3" value="orders">
				<OrdersTab />
			</TabsContent>
			<TabsContent className="pt-3" value="payments">
				<PaymentsTab />
			</TabsContent>
		</Tabs>
	);
}
