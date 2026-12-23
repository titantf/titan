"use client";

import type { PlayerContractSummary } from "@hype/contracts/player-contracts";
import { Button } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";

import { rewardText, STATUS_LABEL } from "@/components/player-contracts/format";

import type { EventForEdit } from "./types";

/** The contracts the editor may see, by id. */
export type KnownContracts = ReadonlyMap<string, PlayerContractSummary>;

export const knownContracts = (initial?: EventForEdit): KnownContracts =>
	new Map((initial?.contracts ?? []).map((c) => [c.id, c]));

/** "Live, $20 per completion, 3 of 5 left". */
const contractLine = (contract: PlayerContractSummary) =>
	[
		STATUS_LABEL[contract.status],
		`${rewardText(contract)} per completion`,
		`${contract.slotsLeft} of ${contract.slots} left`,
	].join(", ");

/**
 * The Workshop contracts an older event is linked to: each with Remove. New
 * contracts of an event are its own campaign (`EventCampaignField`).
 */
export function EventContractsField({
	ids,
	known,
	onRemove,
}: {
	ids: string[];
	known: KnownContracts;
	onRemove: (id: string) => void;
}) {
	if (ids.length === 0) {
		return null;
	}
	return (
		<div className="space-y-3 md:col-span-2">
			<h3 className="font-medium text-sm">Linked Workshop contracts</h3>
			<ul className="space-y-2">
				{ids.map((id) => {
					const contract = known.get(id);
					const name = contract?.name ?? "A contract from another host";
					return (
						<li
							className="flex items-center gap-3 rounded-lg bg-tint p-3"
							key={id}
						>
							<div className="min-w-0 flex-1">
								<p className="truncate font-medium text-sm">{name}</p>
								{contract ? (
									<p className="text-muted-foreground text-xs">
										{contractLine(contract)}
									</p>
								) : null}
							</div>
							<Button
								aria-label={`Remove ${name} from the event`}
								onClick={() => onRemove(id)}
								size="icon-sm"
								type="button"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</li>
					);
				})}
			</ul>
			<p className="text-muted-foreground text-xs">
				These were paid for on their own. Removing one here does not cancel it.
			</p>
		</div>
	);
}
