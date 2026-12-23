// Every tab of the Contracts page: the Handler stands above all of them
// (#1602). He is mounted once, here, so a change of tab keeps him in place and
// his 3D model loads one time; he talks about the tab that is open.
import type { ReactNode } from "react";

import { ContractsMerchant } from "@/components/merchants/merchants";

export default function ContractsLayout({ children }: { children: ReactNode }) {
	return (
		<>
			<ContractsMerchant />
			{children}
		</>
	);
}
