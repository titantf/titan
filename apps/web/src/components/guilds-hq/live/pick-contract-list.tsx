"use client";

import type { GuildPoolContract } from "@hype/contracts/guild-contracts";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useState } from "react";

import { amount } from "../words";

const CATEGORY_NAMES: Record<GuildPoolContract["category"], string> = {
	class: "Rank",
	job: "Bounty",
	side: "Side",
};

/** Search on name, description and task texts, case-insensitive. */
export function filterPool(
	items: readonly GuildPoolContract[],
	query: string
): GuildPoolContract[] {
	const q = query.trim().toLowerCase();
	if (!q) {
		return [...items];
	}
	return items.filter((c) =>
		[c.name, c.description, ...c.tasks].some((text) =>
			text.toLowerCase().includes(q)
		)
	);
}

/** What the contract asks: its tasks, or the score to reach. */
function Asks({ contract }: { contract: GuildPoolContract }) {
	if (contract.scoreGoal > 0) {
		return (
			<p className="text-muted-foreground text-xs">
				Reach a score of {amount(contract.scoreGoal)}
			</p>
		);
	}
	const more = contract.tasks.length - 3;
	return (
		<ul className="list-disc space-y-0.5 pl-4 text-muted-foreground text-xs">
			{contract.tasks.slice(0, 3).map((task) => (
				<li key={task}>{task}</li>
			))}
			{more > 0 ? (
				<li>
					{more} more {more === 1 ? "task" : "tasks"}
				</li>
			) : null}
		</ul>
	);
}

/**
 * The contract pool an officer picks from: a search box and one row per
 * contract with its pick button. `busyId` is the pick in flight.
 */
export function PickContractList({
	busyId,
	items,
	onPick,
}: {
	busyId: string | null;
	items: readonly GuildPoolContract[];
	onPick: (contractId: string) => void;
}) {
	const [query, setQuery] = useState("");
	const shown = filterPool(items, query);
	if (items.length === 0) {
		return (
			<p className="rounded-xl bg-tint p-4 text-sm">
				No contract can be picked right now: the pool has none left for this
				week.
			</p>
		);
	}
	return (
		<div className="space-y-3">
			<Input
				aria-label="Search contracts"
				onChange={(e) => setQuery(e.target.value)}
				placeholder="Search contracts"
				type="search"
				value={query}
			/>
			{shown.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No contract matches "{query.trim()}".
				</p>
			) : (
				<ul aria-label="Contract pool" className="space-y-2">
					{shown.map((contract) => (
						<li
							className="flex items-start justify-between gap-3 rounded-xl bg-tint p-3"
							key={contract.contractId}
						>
							<div className="min-w-0 space-y-1">
								<p className="font-semibold leading-tight">
									{contract.name}
									<span className="ml-2 font-normal text-muted-foreground text-xs">
										{CATEGORY_NAMES[contract.category]}
									</span>
								</p>
								{contract.description ? (
									<p className="text-muted-foreground text-xs">
										{contract.description}
									</p>
								) : null}
								<Asks contract={contract} />
							</div>
							<Button
								aria-label={`Pick ${contract.name}`}
								busy={busyId !== null}
								onClick={() => onPick(contract.contractId)}
								size="sm"
							>
								{busyId === contract.contractId ? "Picking" : "Pick"}
							</Button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
