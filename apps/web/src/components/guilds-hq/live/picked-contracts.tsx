"use client";

import type {
	GuildContractWeek,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
import { GUILD_RUN_POINTS } from "@hype/contracts/guild-picks-rules";
import { formatLeft } from "@hype/contracts/guilds-week";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, PinIcon, PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { MedalBar } from "../hq/medal-bar";
import { Panel, PlayerFace } from "../parts";
import { amount, MEDAL_NAMES } from "../words";

/** Officers get the pin button; members see the "Focus" mark on the pinned one. */
function PinMark({
	busy,
	contract,
	onPin,
}: {
	busy: boolean;
	contract: GuildPickedContract;
	/** Absent: the viewer cannot pin, only the mark is drawn. */
	onPin?: (contractId: string, pinned: boolean) => void;
}) {
	if (onPin) {
		return (
			<Button
				aria-label={`${contract.pinned ? "Unpin" : "Pin"} ${contract.name}`}
				aria-pressed={contract.pinned}
				className={cn(
					contract.pinned
						? "bg-tint-strong text-foreground"
						: "text-muted-foreground"
				)}
				disabled={busy}
				onClick={() => onPin(contract.contractId, !contract.pinned)}
				size="icon-sm"
				title={
					contract.pinned
						? "Pinned: shown first to every member"
						: "Pin: show it first to every member"
				}
				variant="ghost"
			>
				<PinIcon className={cn(contract.pinned && "fill-current")} />
			</Button>
		);
	}
	return contract.pinned ? (
		<span className="inline-flex h-6 items-center gap-1 rounded-md bg-tint-strong px-1.5 font-semibold text-xs">
			<PinIcon aria-hidden="true" className="size-3 fill-current" />
			Focus
		</span>
	) : null;
}

/** Best contributors and how many members added, with who picked it. */
export function ContractContributors({
	contract,
	members,
}: {
	contract: GuildPickedContract;
	members: number;
}) {
	const pick = contract.pickedBy ? ` · ${contract.pickedBy.name}'s pick` : "";
	if (contract.top.length === 0) {
		return (
			<p className="text-muted-foreground text-xs">
				Nobody has added yet{pick}
			</p>
		);
	}
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
			<ol
				aria-label="Top contributors"
				className="flex min-w-0 flex-wrap gap-x-3 gap-y-1"
			>
				{contract.top.map(({ amount: added, player }) => (
					<li className="flex items-center gap-1.5" key={player.userId}>
						<PlayerFace className="size-5" player={player} />
						<span className="font-medium">{player.name}</span>
						<span className="text-muted-foreground tabular-nums">
							{amount(added)}
						</span>
					</li>
				))}
			</ol>
			<span className="text-muted-foreground tabular-nums">
				{contract.contributors} of {members} added{pick}
			</span>
		</div>
	);
}

/** Where a bar stands: completed, or what is left to the goal. */
export function ContractStatus({
	contract,
}: {
	contract: GuildPickedContract;
}) {
	if (contract.completed) {
		return (
			<span className="inline-flex items-center gap-1 font-semibold text-xs">
				<CheckIcon aria-hidden="true" className="size-3.5" />
				Completed
				{contract.medal ? ` · ${MEDAL_NAMES[contract.medal]}` : ""}
			</span>
		);
	}
	return (
		<span className="text-muted-foreground text-xs tabular-nums">
			{amount(contract.goal - contract.progress)} points to go
			{contract.medal ? ` · ${MEDAL_NAMES[contract.medal]} reached` : ""}
		</span>
	);
}

/** One picked contract: its name, the guild's bar, and who carried it. */
export function PickedContractCard({
	busy = false,
	contract,
	members,
	onPin,
}: {
	busy?: boolean;
	contract: GuildPickedContract;
	/** Members of the guild, for "4 of 12 added". */
	members: number;
	onPin?: (contractId: string, pinned: boolean) => void;
}) {
	return (
		<article
			aria-label={contract.name}
			className={cn(
				"flex flex-col gap-3 rounded-2xl border bg-card p-4",
				contract.pinned && "border-(--guild)"
			)}
		>
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<h3 className="font-semibold leading-tight">{contract.name}</h3>
					{contract.description ? (
						<p className="mt-1 line-clamp-2 text-muted-foreground text-sm">
							{contract.description}
						</p>
					) : null}
				</div>
				<PinMark busy={busy} contract={contract} onPin={onPin} />
			</div>
			<MedalBar
				goal={contract.goal}
				progress={contract.progress}
				unit="points"
			/>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<ContractStatus contract={contract} />
				<span className="text-muted-foreground text-xs tabular-nums">
					Up to {amount(contract.cap)} per member
				</span>
			</div>
			<ContractContributors contract={contract} members={members} />
		</article>
	);
}

/**
 * The HQ's guild contracts: this week's picks with the guild's bars, the
 * pick button for officers and the owner, and the way to last week's
 * results. Buttons call back; without `onPick` / `onPin` nothing can change.
 */
export function PickedContracts({
	busy = false,
	members,
	nowMs,
	onPick,
	onPin,
	resultsHref,
	week,
}: {
	busy?: boolean;
	members: number;
	nowMs: number;
	onPick?: () => void;
	onPin?: (contractId: string, pinned: boolean) => void;
	resultsHref: string;
	week: GuildContractWeek;
}) {
	const manage = week.canManage;
	const picked = week.contracts.length;
	const canPick = manage && onPick && picked < week.picksMax;
	const left = formatLeft(new Date(week.weekEnd).getTime() - nowMs);
	return (
		<Panel
			aside={`${picked} of ${week.picksMax} picked · ends in ${left}`}
			id="guild-contracts"
			title="Guild contracts"
		>
			<p className="mb-4 text-muted-foreground text-sm">
				Runs members start after a contract is picked fill its bar: a finished
				run adds {GUILD_RUN_POINTS} points, an unfinished one its share. Members
				count 24 hours after joining.
			</p>
			{picked === 0 ? (
				<p className="mb-4 rounded-xl bg-tint p-4 text-sm">
					{manage
						? "No contract picked this week. Pick one from the contract pool to give the guild a shared goal."
						: "Your officers have not picked a contract this week."}
				</p>
			) : (
				<div className="mb-4 grid gap-3 md:grid-cols-2">
					{week.contracts.map((contract) => (
						<PickedContractCard
							busy={busy}
							contract={contract}
							key={contract.contractId}
							members={members}
							onPin={manage ? onPin : undefined}
						/>
					))}
				</div>
			)}
			<div className="flex flex-wrap items-center gap-2">
				{canPick ? (
					<Button disabled={busy} onClick={onPick} size="sm">
						<PlusIcon aria-hidden="true" />
						Pick a contract
					</Button>
				) : null}
				<Button
					nativeButton={false}
					render={<Link href={resultsHref as Route} />}
					size="sm"
					variant="outline"
				>
					Last week's results
				</Button>
			</div>
		</Panel>
	);
}
