import type { ReactNode } from "react";

import { FirstContracts } from "./first-contracts";
import type { HubContract } from "./types";

/** Finished contracts shown before "Show all". */
const SHOWN = 6;

/** Everything done on a tab, dimmed, each with when it was claimed. */
export function CompletedContracts({
	children,
	list,
}: {
	/** Draws the cards of the contracts it gets. */
	children: (list: HubContract[]) => ReactNode;
	list: HubContract[];
}) {
	if (list.length === 0) {
		return null;
	}
	return (
		<section aria-labelledby="completed-contracts">
			<h2
				className="mb-4 rounded-2xl bg-tint px-4 py-3 text-center font-display font-extrabold text-xl uppercase leading-none"
				id="completed-contracts"
			>
				Completed
			</h2>
			<FirstContracts first={SHOWN} list={list}>
				{children}
			</FirstContracts>
		</section>
	);
}
