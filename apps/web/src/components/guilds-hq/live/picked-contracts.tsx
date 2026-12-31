"use client";

import type {
	GuildContractWeek,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
import {
	GUILD_CONTRACT_TAKES_MAX,
	GUILD_TAKES_FULL,
} from "@hype/contracts/guild-picks-rules";
import { nextMedal } from "@hype/contracts/guilds-rules";
import { formatLeft, weekNumber } from "@hype/contracts/guilds-week";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	AwardIcon,
	FlagIcon,
	type LucideIcon,
	PinIcon,
	PlusIcon,
	ScrollTextIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { Num } from "@/components/core/num";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { NewHere } from "@/components/site/section-visit";
import { PlayerLink } from "@/components/social/profile-hover";

import { MedalBar } from "../hq/medal-bar";
import { ShareBar } from "../hq/share-bar";
import { PlayerFace } from "../parts";
import { amount, MEDAL_NAMES } from "../words";
import { ContractMembersButton, MyCountdown } from "./contract-members";
import { CardTasks, ContractDetails } from "./contract-tasks";

const CATEGORY_ICONS: Record<GuildPickedContract["category"], LucideIcon> = {
	class: AwardIcon,
	job: ScrollTextIcon,
	side: FlagIcon,
};

/** Columns for the cards of the week, the pick slot among them. */
const COLUMNS: Record<number, string> = {
	2: "md:grid-cols-2",
	// Two beside each other on a tablet: the third takes the whole next row.
	3: "md:grid-cols-2 md:max-lg:*:last:col-span-2 lg:grid-cols-3",
};

/**
 * A card's two parts sit on rows that the cards beside it share, so the bars
 * stand on one line however long a text or a list of names is.
 */
const SHARED_ROWS = "md:row-span-2 md:grid md:grid-rows-subgrid";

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
				busy={busy}
				className={cn(
					contract.pinned
						? "bg-tint-strong text-foreground"
						: "text-muted-foreground"
				)}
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
	over = false,
}: {
	contract: GuildPickedContract;
	members: number;
	/** The week has ended: nobody can add any more. */
	over?: boolean;
}) {
	const pick = contract.pickedBy ? ` · ${contract.pickedBy.name}'s pick` : "";
	const { contributors } = contract;
	// Who added and then left still counts, so a finished week says no "of 12":
	// that number is the guild of today (#4277).
	const added = over
		? `${contributors} ${contributors === 1 ? "member" : "members"} added`
		: `${contributors} of ${Math.max(members, contributors)} added`;
	if (contract.top.length === 0) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
				<p className="text-muted-foreground">
					{over ? "Nobody added points" : "Nobody has added yet"}
					{pick}
				</p>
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
				{contract.top.map(({ amount: points, player }) => (
					<li
						className="flex min-w-0 max-w-full items-center gap-1.5"
						key={player.userId}
					>
						<PlayerFace className="size-5" player={player} />
						<PlayerLink
							className="truncate font-medium hover:underline"
							steamId={player.steamId}
						>
							<ReadFlairName steamId={player.steamId}>
								{player.name}
							</ReadFlairName>
						</PlayerLink>
						<PlayerBadges marks="contributor" steamId={player.steamId} />
						<span className="text-muted-foreground tabular-nums">
							{`${amount(points)} ${points === 1 ? "point" : "points"}`}
						</span>
					</li>
				))}
			</ol>
			<span className="flex items-center gap-2 text-muted-foreground tabular-nums">
				{added}
				{pick}
				<ContractMembersButton contract={contract} />
			</span>
		</div>
	);
}

/** How often the viewer took it this week, of the takes one week allows. */
function TakesLine({ contract }: { contract: GuildPickedContract }) {
	const taken = contract.run?.taken;
	// An API from before the takes were counted.
	if (taken === undefined) {
		return null;
	}
	return (
		<p className="text-muted-foreground text-xs tabular-nums">
			{Math.min(taken, GUILD_CONTRACT_TAKES_MAX)} of {GUILD_CONTRACT_TAKES_MAX}{" "}
			taken this week
		</p>
	);
}

/** Finished, but 0 points: why, once the clock of a new member is gone. */
function NoPointsLine({ contract }: { contract: GuildPickedContract }) {
	const { mine, run } = contract;
	const finished = run?.status === "complete" || run?.status === "rewarded";
	if (!(finished && mine) || mine.raw > 0 || mine.countsFrom) {
		return null;
	}
	return (
		<p className="text-muted-foreground text-xs">
			You finished it in your first 24 hours in the guild, so it added no
			points.
		</p>
	);
}

/** Without a button of its own yet: the tab where it is taken and claimed. */
function OnContractsPage({ contract }: { contract: GuildPickedContract }) {
	const status = contract.run?.status;
	if (!contract.run || status === "active") {
		return null;
	}
	const taken = contract.run.taken ?? 0;
	if (status !== "complete" && taken >= GUILD_CONTRACT_TAKES_MAX) {
		return <p className="text-muted-foreground text-sm">{GUILD_TAKES_FULL}</p>;
	}
	return (
		<Link
			className={cn(
				buttonVariants({ size: "lg", variant: "outline" }),
				"w-full"
			)}
			href={"/contracts/guild" as Route}
		>
			{status === "complete" ? "Claim it" : "Take it"} on the Contracts page
		</Link>
	);
}

/**
 * One picked contract: its tasks with the viewer's progress (#1655), the
 * guild's bar with its three medals, the points so far and the next medal,
 * the viewer's own share, and who carried it. Opening it shows the full text
 * and every task. `action` is what the viewer can do with it, else a link to
 * where they can. `wide` lays the only contract of a week out across the page.
 */
export function PickedContractCard({
	action,
	busy = false,
	contract,
	members,
	onPin,
	wide = false,
}: {
	action?: ReactNode;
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
	const [open, setOpen] = useState(false);
	return (
		<article
			aria-label={contract.name}
			className={cn(
				"flex min-w-0 flex-col gap-3.5 rounded-2xl bg-card p-4",
				wide
					? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-x-8 lg:p-5"
					: SHARED_ROWS
			)}
		>
			<div className="flex min-w-0 flex-col gap-3.5">
				<div className="flex items-start gap-3">
					<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint-strong">
						<Icon aria-hidden="true" className="size-5" />
					</span>
					<div className="min-w-0 flex-1">
						<h3 className="text-balance break-words font-display font-extrabold text-xl uppercase leading-none">
							{contract.name}
							<NewHere
								className="ml-2 align-middle font-sans"
								id={contract.contractId}
							/>
						</h3>
						{contract.description ? (
							<p className="mt-1 text-muted-foreground text-sm">
								{contract.description}
							</p>
						) : null}
					</div>
					<PinMark busy={busy} contract={contract} onPin={onPin} />
				</div>
				<CardTasks contract={contract} onOpen={() => setOpen(true)} />
				{action ?? <OnContractsPage contract={contract} />}
				<TakesLine contract={contract} />
			</div>
			<div className={cn("flex min-w-0 flex-col gap-3.5", wide && "mt-auto")}>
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
				<NoPointsLine contract={contract} />
				<ContractContributors contract={contract} members={members} />
			</div>
			<ContractDetails contract={contract} onOpenChange={setOpen} open={open} />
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
			className="flex min-h-44 flex-col items-center justify-center gap-4 rounded-2xl bg-tint p-5 text-center md:row-span-2"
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
			<Button busy={busy} onClick={onPick} size="lg">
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
	actionOf,
	busy = false,
	members,
	nowMs,
	onPick,
	onPin,
	own = true,
	week,
}: {
	/** What the viewer can do with a pick: take it, claim it. */
	actionOf?: (contractId: string) => ReactNode;
	busy?: boolean;
	members: number;
	nowMs: number;
	onPick?: () => void;
	onPin?: (contractId: string, pinned: boolean) => void;
	/** The viewer is in this guild. */
	own?: boolean;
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
					{own ? "Your" : "The"} officers have not picked a contract this week.
				</p>
			) : (
				<div className={cn("grid gap-4", COLUMNS[Math.min(cards, 3)])}>
					{week.contracts.map((contract) => (
						<PickedContractCard
							action={actionOf?.(contract.contractId)}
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
