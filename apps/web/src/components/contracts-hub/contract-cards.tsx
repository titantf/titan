"use client";

import { cn } from "@hype/ui/lib/utils";

import { ContractCard, contractTitle } from "./contract-card";
import { ContractRow } from "./contract-row";
import { ContractStack } from "./contract-stack";
import type { ContractsHub, HubActions, HubContract, HubLayout } from "./types";

/**
 * A list of contracts in the view the player picked (#990): cards, a stack or
 * rows. All three draw the same contract card, so an action, a clock or a
 * reward is the same in each.
 */
export function ContractCards({
	actions,
	className = "md:grid-cols-2 xl:grid-cols-3",
	full,
	label,
	layout,
	list,
	newIds,
	nowMs,
	viewer,
}: {
	actions: HubActions;
	/** The columns of the card view. */
	className?: string;
	/** Why no more can be taken now, or null while there is a free place. */
	full: string | null;
	/** What the list is, for screen readers. */
	label: string;
	layout: HubLayout;
	list: readonly HubContract[];
	/** What came since the player's last visit (#1559). */
	newIds?: ReadonlySet<string>;
	nowMs: number;
	viewer: ContractsHub["viewer"];
}) {
	const card = (contract: HubContract) => (
		<ContractCard
			actions={actions}
			contract={contract}
			full={full}
			isNew={newIds?.has(contract.id)}
			nowMs={nowMs}
			viewer={viewer}
		/>
	);
	if (layout === "stack") {
		return (
			<ContractStack
				cards={list.map((contract) => ({
					card: card(contract),
					id: contract.id,
					name: contractTitle(contract),
				}))}
				key={list.map((contract) => contract.id).join(" ")}
				label={label}
			/>
		);
	}
	if (layout === "list") {
		return (
			<ul aria-label={label} className="grid grid-cols-1 gap-2">
				{list.map((contract) => (
					<li className="flex" key={contract.id}>
						<ContractRow
							actions={actions}
							card={card(contract)}
							contract={contract}
							full={full}
							isNew={newIds?.has(contract.id)}
							nowMs={nowMs}
							signedIn={viewer !== null}
						/>
					</li>
				))}
			</ul>
		);
	}
	return (
		<ul aria-label={label} className={cn("grid grid-cols-1 gap-4", className)}>
			{list.map((contract) => (
				<li className="flex [&>article]:w-full" key={contract.id}>
					{card(contract)}
				</li>
			))}
		</ul>
	);
}
