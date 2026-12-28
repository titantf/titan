import type { ReactNode } from "react";

import { MoreMessages } from "@/i18n/provider";
import { messagesFor } from "@/i18n/server";

/** The Inventory tab opens in place from any other: its texts are always here. */
export default async function ProfileLayout({
	children,
}: {
	children: ReactNode;
}) {
	return (
		<MoreMessages messages={await messagesFor("inventory")}>
			{children}
		</MoreMessages>
	);
}
