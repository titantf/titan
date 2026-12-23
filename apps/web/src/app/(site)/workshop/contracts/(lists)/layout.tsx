// The lists of Workshop contracts (the board and "My contracts"): the Handler
// stands above both, as on the Contracts page (#1602). The designer and a
// contract's own page are outside this group and have no merchant.
import type { ReactNode } from "react";

import { WorkshopContractsMerchant } from "@/components/merchants/merchants";

export default function WorkshopContractListsLayout({
	children,
}: {
	children: ReactNode;
}) {
	return (
		<>
			<WorkshopContractsMerchant />
			{children}
		</>
	);
}
