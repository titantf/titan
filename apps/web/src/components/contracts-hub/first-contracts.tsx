"use client";

import { Button } from "@hype/ui/components/button";
import { goToNew } from "@hype/ui/lib/focus-near";
import { type ReactNode, useState } from "react";

import type { HubContract } from "./types";

/** The first contracts of a long list, and a button that shows the rest. */
export function FirstContracts({
	children,
	first,
	list,
}: {
	/** Draws the cards of the contracts it gets. */
	children: (list: HubContract[]) => ReactNode;
	first: number;
	list: HubContract[];
}) {
	const [all, setAll] = useState(false);
	return (
		<>
			{children(all ? list : list.slice(0, first))}
			{all || list.length <= first ? null : (
				<div className="pt-4 text-center">
					<Button
						onClick={() => setAll(true)}
						onFocus={goToNew}
						size="sm"
						variant="outline"
					>
						Show all {list.length}
					</Button>
				</div>
			)}
		</>
	);
}
