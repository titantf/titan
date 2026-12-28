import type { ReactNode } from "react";

import { MoreMessages } from "@/i18n/provider";
import { messagesFor } from "@/i18n/server";

/** Breeding picks pets with the inventory's parts: it needs their texts. */
export default async function PetBreedingLayout({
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
