"use client";

import type {
	GuildContractWeek,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
import { nextMedal } from "@hype/contracts/guilds-rules";
import { formatLeft, weekNumber } from "@hype/contracts/guilds-week";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	AwardIcon,
	FlagIcon,
	type LucideIcon,
	PinIcon,
	PlusIcon,
	ScrollTextIcon,
} from "lucide-react";

import { Num } from "@/components/core/num";
import { PlayerLevel } from "@/components/player/player-level";

import { MedalBar } from "../hq/medal-bar";
import { ShareBar } from "../hq/share-bar";
import { PlayerFace } from "../parts";
import { amount, MEDAL_NAMES } from "../words";
import { ContractMembersButton, MyCountdown } from "./contract-members";

const CATEGORY_ICONS: Record<GuildPickedContract["category"], LucideIcon> = {
	class: AwardIcon,
	job: ScrollTextIcon,
	side: FlagIcon,
};

/** Columns for the cards of the week, the pick slot among them. */
const COLUMNS: Record<number, string> = {
	2: "md:grid-cols-2",
	3: "md:grid-cols-2 lg:grid-cols-3",
};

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
		<span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-tint-strong px-1.5 font-semibold text-xs">
			<PinIcon aria-hidden="true" className="size-3 fill-current" />
			Focus
		</span>
	) : null;
}

/**
 * Best contributors and how many members added, with who picked it, and (in
 * the running week) the button to every member's part.
 */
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
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
				<p className="text-muted-foreground">Nobody has added yet{pick}</p>
				<ContractMembersButton contract={contract} />
			</div>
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
						<PlayerLevel marks={false} steamId={player.steamId} />
						<span className="text-muted-foreground tabular-nums">
							{amount(added)}
						</span>
					</li>
				))}
			</ol>
			<span className="flex items-center gap-2 text-muted-foreground tabular-nums">
				{contract.contributors} of {members} added{pick}
				<ContractMembersButton contract={contract} />
			</span>
		</div>
	);
}

/** What one run asks, in a line: the description, else the tasks. */
function asks({ description, tasks }: GuildPickedContract): string {
	if (description) {
		return description;
	}
	const [first, ...more] = tasks;
	if (!first) {
		return "";
	}
	return more.length > 0 ? `${first}, and ${more.length} more` : first;
}

/**
 * One picked contract: what it asks, the guild's bar with its three medals,
 * the points so far and the next medal, the viewer's own share, and who
 * carried it. `wide` lays the only contract of a week out across the page.
 */
export function PickedContractCard({
	busy = false,
	contract,
	members,
	onPin,
	wide = false,
}: {
	busy?: boolean;
	contract: GuildPickedContract;
	/** Members of the guild, for "4 of 12 added". */
	members: number;
	onPin?: (contractId: string, pinned: boolean) => void;
	wide?: boolean;
}) {
	// An API from before the category was sent: the plain contract icon.
	const Icon = CATEGORY_ICONS[contract.category] ?? ScrollTextIcon;
	const next = nextMedal(contract.progress, contract.goal);
	const line = asks(contract);
	return (
		<article
			aria-label={contract.name}
			className={cn(
				"flex min-w-0 flex-col gap-3.5 rounded-2xl bg-card p-4",
				wide &&
					"lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-x-8 lg:p-5"
			)}
		>
			<div className="flex items-start gap-3">
				<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint-strong">
					<Icon aria-hidden="true" className="size-5" />
				</span>
				<div className="min-w-0 flex-1">
					<h3 className="text-balance break-words font-display font-extrabold text-xl uppercase leading-none">
						{contract.name}
					</h3>
					{line ? (
						<p className="mt-1 line-clamp-2 text-muted-foreground text-sm">
							{line}
						</p>
					) : null}
				</div>
				<PinMark busy={busy} contract={contract} onPin={onPin} />
			</div>
			<div className="mt-auto flex min-w-0 flex-col gap-3.5">
				<div>
					<MedalBar
						goal={contract.goal}
						progress={contract.progress}
						unit="points"
					/>
					<div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
						<p className="text-sm">
							<span className="font-display font-extrabold text-2xl tabular-nums leading-none">
								<Num value={contract.progress} />
							</span>{" "}
							<span className="text-muted-foreground">
								/ <Num value={contract.goal} /> points
							</span>
						</p>
						<p className="font-medium text-sm">
							{next
								? `${MEDAL_NAMES[next.medal]} in ${amount(next.missing)}`
								: "All three medals earned"}
						</p>
					</div>
				</div>
				{contract.mine ? (
					<ShareBar
						cap={contract.cap}
						counted={contract.mine.counted}
						unit="points"
					/>
				) : null}
				{contract.mine?.countsFrom ? (
					<MyCountdown countsFrom={contract.mine.countsFrom} />
				) : null}
				<ContractContributors contract={contract} members={members} />
			</div>
		</article>
	);
}

/** The open picks of the week: one slot with the button, for officers. */
function PickSlot({
	busy,
	first,
	left,
	onPick,
}: {
	busy: boolean;
	/** No contract is picked yet. */
	first: boolean;
	left: number;
	onPick: () => void;
}) {
	return (
		<article
			aria-label="Open picks"
			className="flex min-h-44 flex-col items-center justify-center gap-4 rounded-2xl bg-tint p-5 text-center"
		>
			<div>
				<h3 className="font-display font-extrabold text-xl uppercase leading-none">
					{left} {left === 1 ? "pick" : "picks"} left
				</h3>
				<p className="mt-1.5 text-balance text-muted-foreground text-sm">
					{first
						? "Pick a contract to give the guild a shared goal this week."
						: "Every pick adds another shared goal for this week."}
				</p>
			</div>
			<Button disabled={busy} onClick={onPick} size="lg">
				<PlusIcon aria-hidden="true" />
				Pick a contract
			</Button>
		</article>
	);
}

/**
 * The HQ's guild contracts: this week's picks with the guild's bars, and the
 * pick slot for officers and the owner. Buttons call back; without `onPick`
 * / `onPin` nothing can change. Last week's results are a tab of their own.
 */
export function PickedContracts({
	busy = false,
	members,
	nowMs,
	onPick,
	onPin,
	week,
}: {
	busy?: boolean;
	members: number;
	nowMs: number;
	onPick?: () => void;
	onPin?: (contractId: string, pinned: boolean) => void;
	week: GuildContractWeek;
}) {
	const manage = week.canManage;
	const picked = week.contracts.length;
	const openPicks = week.picksMax - picked;
	const slot = manage && onPick && openPicks > 0 ? onPick : null;
	const cards = picked + (slot ? 1 : 0);
	const start = new Date(week.weekStart).getTime();
	const left = formatLeft(new Date(week.weekEnd).getTime() - nowMs);
	return (
		<section
			aria-labelledby="guild-contracts-title"
			className="space-y-4"
			id="guild-contracts"
		>
			<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="guild-contracts-title"
				>
					Guild contracts
				</h2>
				<p className="text-muted-foreground text-sm">
					One bar for everyone. Week {weekNumber(start)} ends in {left}.
				</p>
			</div>
			{cards === 0 ? (
				<p className="rounded-2xl bg-card p-5 text-center text-muted-foreground text-sm">
					Your officers have not picked a contract this week.
				</p>
			) : (
				<div className={cn("grid gap-4", COLUMNS[Math.min(cards, 3)])}>
					{week.contracts.map((contract) => (
						<PickedContractCard
							busy={busy}
							contract={contract}
							key={contract.contractId}
							members={members}
							onPin={manage ? onPin : undefined}
							wide={cards === 1}
						/>
					))}
					{slot ? (
						<PickSlot
							busy={busy}
							first={picked === 0}
							left={openPicks}
							onPick={slot}
						/>
					) : null}
				</div>
			)}
		</section>
	);
}
