"use client";

import { Button } from "@hype/ui/components/button";
import { type ComponentProps, useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";

import { type OpenBonus, openBonuses } from "./open-bonuses";
import { Count } from "./task-bar";
import type { HubActions, HubContract } from "./types";

/** What a turn-in now would miss: each open bonus, how far it is, its credits. */
function OpenBonusList({ bonuses }: { bonuses: readonly OpenBonus[] }) {
	return (
		<ul className="space-y-1.5">
			{bonuses.map((b) => (
				<li
					className="flex items-center justify-between gap-3 rounded-md bg-muted/60 px-3 py-2 text-sm"
					key={b.id}
				>
					<span className="min-w-0">
						{b.title}
						<span className="block">
							<Count max={b.goal} value={b.progress} />
						</span>
					</span>
					<CurrencyAmount
						amount={b.bonusCents}
						className="shrink-0 font-semibold"
						currency="credits"
						sign="+"
					/>
				</li>
			))}
		</ul>
	);
}

/**
 * Claims finished contracts. With a bonus still open it first shows what the
 * player would miss (#1795): a contract that is turned in counts no more.
 * `nowMs`: the server's time, the clock of the device can be off (#5945).
 */
export function ClaimButton({
	contracts,
	nowMs,
	onClaim,
	...button
}: Omit<ComponentProps<typeof Button>, "onClick"> & {
	contracts: readonly HubContract[];
	nowMs: number;
	onClaim: HubActions["onClaim"];
}) {
	const [asking, setAsking] = useState(false);
	const [missed, setMissed] = useState<OpenBonus[]>([]);
	const claim = () => onClaim(contracts.map((c) => c.id));
	const one = missed.length === 1;
	return (
		<>
			<Button
				{...button}
				onClick={() => {
					const open = contracts.flatMap((c) => openBonuses(c, nowMs));
					if (open.length === 0) {
						claim();
						return;
					}
					setMissed(open);
					setAsking(true);
				}}
			/>
			<ConfirmDialog
				body={<OpenBonusList bonuses={missed} />}
				confirmLabel="Claim anyway"
				description={`If you turn in now, you do not get ${one ? "its" : "their"} credits.`}
				onConfirm={claim}
				onOpenChange={setAsking}
				open={asking}
				title={
					one ? "A bonus is not done" : `${missed.length} bonuses are not done`
				}
			/>
		</>
	);
}
