"use client";

import { Button } from "@hype/ui/components/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon, PinIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { NewMark } from "@/components/site/new-mark";
import { CardActions } from "./card-actions";
import { FestiveMark } from "./festive-progress";
import { type DisplayState, displayState, isOpen } from "./hub-model";
import { KindTab, kindVars, Stars, TIERS } from "./kind-meta";
import { describeRule } from "./law-words";
import { PackArt, PackSteps } from "./pack-steps";
import { RewardRow } from "./reward-row";
import { RuleDisclosure } from "./rule-disclosure";
import { TakeAction } from "./take-action";
import { takesFromBoard } from "./take-words";
import { Count, FillBar, TaskBar } from "./task-bar";
import { TimeStrip } from "./time-strip";
import type { ContractsHub, HubActions, HubContract } from "./types";

const FRAME: Record<DisplayState, string> = {
	active: "bg-card",
	claimed: "bg-card",
	ended: "bg-card",
	late: "bg-card ring-2 ring-destructive/50",
	locked: "bg-tint",
	offered: "bg-tint",
	ready: "bg-card ring-2 ring-success/60",
};

/** The stamped rank of a class contract: S, SS, SSS, GQ, 10Y, 100Y. */
function TierStamp({ contract }: { contract: HubContract }) {
	if (!contract.tier) {
		return null;
	}
	return (
		<span
			aria-hidden="true"
			className="mr-1.5 -rotate-6 rounded-md border-(--kind) border-2 px-1.5 py-0.5 font-display font-extrabold text-(--kind) text-lg uppercase leading-none"
		>
			{TIERS[contract.tier].stamp}
		</span>
	);
}

function PinButton({
	contract,
	title,
	onPin,
}: {
	contract: HubContract;
	title: string;
	onPin: HubActions["onPin"];
}) {
	return (
		<Button
			aria-label={`${contract.pinned ? "Untrack" : "Track"} ${title}`}
			aria-pressed={contract.pinned}
			className={cn(
				contract.pinned
					? "bg-tint-strong text-foreground"
					: "text-muted-foreground"
			)}
			onClick={() => onPin(contract.id, !contract.pinned)}
			size="icon-sm"
			title={
				contract.pinned
					? "Tracked: shown first and on your in-game side panel"
					: "Track: show it first and on your in-game side panel"
			}
			variant="ghost"
		>
			<PinIcon className={cn(contract.pinned && "fill-current")} />
		</Button>
	);
}

/** Score contracts: one bar for the score, then what adds to it. */
function ScoreBody({ contract }: { contract: HubContract }) {
	return (
		<div className="space-y-2">
			<div className="flex items-center gap-3">
				<FillBar
					className="flex-1"
					label="Contract score"
					max={contract.scoreGoal}
					value={contract.score}
				/>
				<Count max={contract.scoreGoal} unit="CP" value={contract.score} />
			</div>
			<ul className="space-y-1 text-sm">
				{contract.tasks.map((task) => (
					<li className="flex items-baseline gap-2" key={task.id}>
						<span className="w-16 shrink-0 font-semibold text-xs tabular-nums">
							+<Num value={task.goal} /> CP
						</span>
						<span className="min-w-0">
							{task.label ?? describeRule(task.rule, 1).sentence}
						</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/**
 * The one big button a card may carry: take a contract off the board (a
 * visitor gets the sign-in link) or claim when ready.
 */
function MainAction({
	contract,
	state,
	pending,
	actions,
	signedIn,
	holding,
}: {
	contract: HubContract;
	state: ReturnType<typeof displayState>;
	pending: boolean;
	actions: HubActions;
	signedIn: boolean;
	holding: string | null;
}) {
	if ((state === "offered" || state === "locked") && takesFromBoard(contract)) {
		return (
			<TakeAction
				contract={contract}
				holding={holding}
				onTake={actions.onTake}
				pending={pending}
				signedIn={signedIn}
				state={state}
			/>
		);
	}
	if (!signedIn) {
		return null;
	}
	if (state === "ready") {
		return (
			<Button
				className="w-full"
				disabled={pending}
				onClick={() => actions.onClaim([contract.id])}
				size="lg"
			>
				{pending ? "Claiming…" : "Claim rewards"}
			</Button>
		);
	}
	return null;
}

/**
 * One contract of any kind as a card: the kind tab, the name (a quest's
 * name is its objective), a bar per task, the rewards, the clock, and the
 * rule behind it. The whole card takes its colour from the kind.
 */
export function ContractCard({
	contract,
	nowMs,
	viewer,
	actions,
	holding = null,
	isNew = false,
}: {
	contract: HubContract;
	nowMs: number;
	viewer: ContractsHub["viewer"];
	actions: HubActions;
	/** Name of the player's open contract (one at a time), or null. */
	holding?: string | null;
	/** It came since the player's last visit (#1559). */
	isNew?: boolean;
}) {
	const state = displayState(contract, nowMs);
	const open = isOpen(state);
	const waiting = state === "offered" || state === "locked";
	const solo = contract.kind === "quest" && contract.tasks.length === 1;
	const [first] = contract.tasks;
	const title =
		solo && first
			? (first.label ?? describeRule(first.rule, first.goal).sentence)
			: contract.name;
	const pending = actions.pending.includes(contract.id);
	let body: ReactNode;
	if (contract.mode === "score") {
		body = <ScoreBody contract={contract} />;
	} else if (contract.pack) {
		body = <PackSteps contract={contract} nowMs={nowMs} pack={contract.pack} />;
	} else {
		body = (
			<ul className="space-y-3">
				{contract.tasks.map((task) => (
					<TaskBar bare={solo} key={task.id} plain={waiting} task={task} />
				))}
			</ul>
		);
	}

	return (
		<article
			aria-label={title}
			className={cn(
				"relative flex flex-col overflow-hidden rounded-2xl",
				FRAME[state],
				!open && "opacity-80"
			)}
			style={kindVars(contract.kind)}
		>
			<div className="flex items-start justify-between gap-2 pr-2 pl-4">
				<div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
					<KindTab contract={contract} />
					<Stars level={contract.tier ? 0 : contract.level} />
					<FestiveMark contract={contract} nowMs={nowMs} />
					{isNew ? <NewMark /> : null}
				</div>
				<div className="flex shrink-0 items-center gap-1 pt-1.5">
					<TierStamp contract={contract} />
					{viewer && open && !waiting && contract.kind !== "challenge" ? (
						<PinButton
							contract={contract}
							onPin={actions.onPin}
							title={title}
						/>
					) : null}
				</div>
			</div>

			<div className="flex flex-1 flex-col gap-3 px-4 pt-2.5 pb-4">
				{contract.pack ? <PackArt pack={contract.pack} /> : null}
				<div>
					<h3
						className={cn(
							"text-balance font-display font-extrabold uppercase leading-[1.05]",
							solo ? "text-lg" : "text-xl"
						)}
					>
						{title}
					</h3>
					{contract.author && !solo ? (
						<p className="text-muted-foreground text-xs">
							From {contract.author}
						</p>
					) : null}
				</div>
				{body}
				<RewardRow className="mt-auto pt-1" rewards={contract.rewards} />
				<MainAction
					actions={actions}
					contract={contract}
					holding={holding}
					pending={pending}
					signedIn={viewer !== null}
					state={state}
				/>
			</div>

			<div className="border-t px-4 py-3">
				<TimeStrip contract={contract} nowMs={nowMs} state={state} />
			</div>

			<Collapsible>
				<div className="flex items-center justify-between gap-2 border-t px-2 py-1.5">
					<CollapsibleTrigger
						render={
							<Button
								className="group text-muted-foreground"
								size="sm"
								variant="ghost"
							/>
						}
					>
						{contract.tasks.length === 1
							? "How this is counted"
							: "How tasks are counted"}
						<ChevronDownIcon className="transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none" />
					</CollapsibleTrigger>
					{viewer ? (
						<CardActions
							actions={actions}
							contract={contract}
							credits={viewer.credits}
							state={state}
							title={title}
						/>
					) : null}
				</div>
				<CollapsibleContent>
					<RuleDisclosure contract={contract} />
				</CollapsibleContent>
			</Collapsible>
		</article>
	);
}
