"use client";

import { formatLeft } from "@hype/contracts/guilds-week";
import { Button } from "@hype/ui/components/button";
import type { GuildContract, GuildHq, HqActions, HqWeekClock } from "../types";
import { ContractCard, METRIC_ICONS } from "./contract-card";
import { PickContractDialog } from "./pick-contract-dialog";

/** May this rank pick and pin? Officers and the owner. */
export const canLead = (rank: string | undefined): boolean =>
	rank === "owner" || rank === "officer";

/**
 * The empty third slot: the officers' choice is still open. The button is
 * drawn only when picking is wired (`onOpen`).
 */
function OfferSlot({
	hq,
	nowMs,
	onOpen,
}: {
	hq: GuildHq;
	nowMs: number;
	onOpen?: () => void;
}) {
	const { offer } = hq;
	if (!offer) {
		return null;
	}
	const leader = canLead(hq.viewer?.rank);
	const left = new Date(offer.closesAt).getTime() - nowMs;
	const fallback = offer.options.find((o) => o.risk === "standard");
	return (
		<article
			aria-label="Third contract: not picked yet"
			className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed p-5 text-center"
		>
			<ul aria-label="The three choices" className="flex gap-2">
				{offer.options.map((option) => {
					const Icon = METRIC_ICONS[option.metric];
					return (
						<li
							className="flex w-24 flex-col items-center gap-1.5 rounded-xl bg-tint px-2 py-3"
							key={option.id}
						>
							<Icon aria-hidden="true" className="size-5" />
							<span className="font-semibold text-xs leading-tight">
								{option.title}
							</span>
						</li>
					);
				})}
			</ul>
			<div>
				<h3 className="font-display font-extrabold text-xl uppercase leading-none">
					{leader ? "Your pick: the third contract" : "Officers are choosing"}
				</h3>
				<p className="mt-1.5 text-muted-foreground text-sm">
					{left > 0 ? `${formatLeft(left)} left. ` : ""}
					{fallback ? `After that, ${fallback.title} is taken.` : ""}
				</p>
			</div>
			{leader && onOpen ? (
				<Button onClick={onOpen} size="lg">
					Choose contract
				</Button>
			) : null}
		</article>
	);
}

/**
 * The guild's contracts: three for the week (the third is the officers'
 * pick) and one for the whole season. The pinned one comes first.
 */
export function ContractsSection({
	actions,
	contracts,
	hq,
	nowMs,
	pickOpen,
	setPickOpen,
	week,
}: {
	/** Absent: read only, no pin buttons and no pick. */
	actions?: HqActions;
	contracts: GuildContract[];
	hq: GuildHq;
	nowMs: number;
	pickOpen: boolean;
	setPickOpen: (open: boolean) => void;
	week: HqWeekClock;
}) {
	const leader = canLead(hq.viewer?.rank);
	const weekly = contracts
		.filter((c) => c.slot === "weekly")
		.sort((a, b) => Number(b.pinned) - Number(a.pinned));
	const season = contracts.filter((c) => c.slot === "season");
	const members = hq.guild.memberCount;
	return (
		<section
			aria-labelledby="contracts-title"
			className="space-y-4"
			id="contracts"
		>
			<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="contracts-title"
				>
					Guild contracts
				</h2>
				<p className="text-muted-foreground text-sm">
					One bar for everyone. Week {week.number} ends in{" "}
					{formatLeft(new Date(week.endsAt).getTime() - nowMs)}.
				</p>
			</div>
			<div className="grid gap-4 lg:grid-cols-3">
				{weekly.map((contract) => (
					<ContractCard
						canPin={leader}
						contract={contract}
						key={contract.id}
						members={members}
						nowMs={nowMs}
						onPin={actions?.onPin}
					/>
				))}
				<OfferSlot
					hq={hq}
					nowMs={nowMs}
					onOpen={actions ? () => setPickOpen(true) : undefined}
				/>
			</div>
			{season.map((contract) => (
				<ContractCard
					canPin={false}
					contract={contract}
					key={contract.id}
					members={members}
					nowMs={nowMs}
					onPin={actions?.onPin}
					wide
				/>
			))}
			{hq.offer && actions ? (
				<PickContractDialog
					color={hq.guild.color}
					nowMs={nowMs}
					offer={hq.offer}
					onOpenChange={setPickOpen}
					onPick={actions.onPick}
					open={pickOpen}
				/>
			) : null}
		</section>
	);
}
