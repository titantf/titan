import type { ReactNode } from "react";

import { MoreMessages } from "@/i18n/provider";
import { messagesFor } from "@/i18n/server";

/** My pets uses parts of the inventory and the Market: it needs their texts. */
export default async function MyPetsLayout({
	children,
}: {
	children: ReactNode;
}) {
	const [inventory, market] = await Promise.all([
		messagesFor("inventory"),
		messagesFor("market"),
	]);
	return (
		<MoreMessages messages={inventory}>
			<MoreMessages messages={market}>{children}</MoreMessages>
		</MoreMessages>
	);
}
