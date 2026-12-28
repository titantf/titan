import type { ReactNode } from "react";

import { MoreMessages } from "@/i18n/provider";
import { messagesFor } from "@/i18n/server";

/** Pets are picked with the inventory's parts here: they need its texts. */
export default async function PetExpeditionsLayout({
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
