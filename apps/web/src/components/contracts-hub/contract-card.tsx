"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PinIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LockBadge } from "@/components/contract-lock/lock-art";
import { lockStepsOf } from "@/components/contract-lock/lock-model";
import { LockOpening } from "@/components/contract-lock/lock-opening";
import { LockPanel } from "@/components/contract-lock/lock-panel";
import { useJustUnlocked } from "@/components/contract-lock/use-just-unlocked";
import { CurrencyText } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { ChallengeContractButton } from "@/components/servers/challenge-now/challenge-button";
import { ContractWant } from "@/components/servers/interested/want-later";
import { NewMark } from "@/components/site/new-mark";
import { CountStepper, DoneStepper } from "@/components/steps/stepper";
import { DropAction, ReportAction } from "./card-actions";
import { ClaimButton } from "./claim-button";
import { taskSegments } from "./contract-stepper";
import { type DisplayState, displayState, isOpen } from "./hub-model";
import { KindTab, kindVars, Stars, TIERS } from "./kind-meta";
import { describeRule } from "./law-words";
import { PackArt, PackSteps } from "./pack-steps";
import { PlusLink } from "./plus-link";
import { RewardRow } from "./reward-row";
import { RuleDetails } from "./rule-details";
import { TakeAction } from "./take-action";
import { entryFeeLine, takesFromBoard } from "./take-words";
import { Count, Target, TaskBar } from "./task-bar";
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

/** What a locked card tones down: less colour, the same contrast. */
const TONED = "saturate-[.35]";

/** A daily contract with one task is named by its objective. */
const isSolo = (contract: HubContract): boolean =>
	contract.kind === "quest" && contract.tasks.length === 1;

const isRunning = (state: DisplayState): boolean =>
	state === "active" || state === "late";

/** The stamped rank of a class contract: S, SS, SSS, GQ, 10Y, 100Y. */
function TierStamp({ contract }: { contract: HubContract }) {
	if (!contract.tier) {
		return null;
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"mr-1.5 -rotate-6 rounded-md border-(--kind-text) border-2 px-1.5 py-0.5 font-display font-extrabold text-(--kind-text) text-lg uppercase leading-none",
				contract.status === "locked" && TONED
			)}
		>
			{TIERS[contract.tier].stamp}
		</span>
	);
}

export function PinButton({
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
function ScoreBody({
	contract,
	locked,
}: {
	contract: HubContract;
	locked: boolean;
}) {
	return (
		<div className="space-y-2">
			{locked ? (
				<p className="flex items-baseline justify-between gap-3 text-sm">
					Contract score
					<Target max={contract.scoreGoal} unit="CP" />
				</p>
			) : (
				<div className="flex items-center gap-3">
					<CountStepper
						className="flex-1"
						label="Contract score"
						max={contract.scoreGoal}
						value={contract.score}
					/>
					<Count max={contract.scoreGoal} unit="CP" value={contract.score} />
				</div>
			)}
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
 * The tasks of a contract: its score, its steps, or a line for each, under a
 * bar with a segment for each once it runs.
 */
function CardBody({
	contract,
	nowMs,
	state,
}: {
	contract: HubContract;
	nowMs: number;
	state: DisplayState;
}) {
	const locked = state === "locked";
	if (contract.mode === "score") {
		return <ScoreBody contract={contract} locked={locked} />;
	}
	if (contract.pack) {
		return <PackSteps contract={contract} nowMs={nowMs} pack={contract.pack} />;
	}
	const waiting = locked || state === "offered";
	const several = contract.tasks.length > 1;
	return (
		<>
			{several && !waiting ? (
				<DoneStepper segments={taskSegments(contract.tasks)} />
			) : null}
			<ul className="space-y-3 empty:hidden">
				{contract.tasks.map((task) => (
					<TaskBar
						bare={isSolo(contract)}
						key={task.id}
						locked={locked}
						plain={waiting}
						several={several}
						task={task}
					/>
				))}
			</ul>
		</>
	);
}

/**
 * The button of a contract from the board, with the lock panel over it while
 * it is locked. When the last requirement is met, the lock springs open here.
 */
function BoardAction({
	children,
	contract,
	full,
	locked,
	onTake,
	pending,
	signedIn,
	state,
}: {
	/** Under the button, for one that is open. */
	children: ReactNode;
	contract: HubContract;
	full: string | null;
	locked: boolean;
	onTake: HubActions["onTake"];
	pending: boolean;
	signedIn: boolean;
	state: DisplayState;
}) {
	// Only a requirement the player worked on opens with the animation, not a
	// daily limit that starts again.
	const [opening, stopOpening] = useJustUnlocked(
		signedIn ? contract.id : null,
		{ locked: locked && Boolean(contract.lockNeeds), open: !locked }
	);
	return (
		<div className="relative flex flex-col gap-2">
			{locked ? <LockPanel steps={lockStepsOf(contract)} /> : null}
			<TakeAction
				contract={contract}
				full={full}
				onTake={onTake}
				pending={pending}
				signedIn={signedIn}
				state={state}
			/>
			{children}
			{opening ? <LockOpening onDone={stopOpening} /> : null}
		</div>
	);
}

/**
 * The one big button a card may carry: take a contract off the board (a
 * visitor gets the sign-in link), give it up while it runs (its window says
 * what that costs before anything happens) or claim when ready. A locked one
 * has the lock panel there (#4896), with what Titan+ is when only members get
 * it. What can be played has "I want to play this" under it (#2202).
 */
export function MainAction({
	contract,
	nowMs,
	state,
	pending,
	actions,
	title,
	viewer,
	full,
}: {
	contract: HubContract;
	state: DisplayState;
	pending: boolean;
	actions: HubActions;
	title: string;
	viewer: ContractsHub["viewer"];
	/** Why no more can be taken now, or null while there is a free place. */
	full: string | null;
	nowMs: number;
}) {
	const board = takesFromBoard(contract);
	const locked = state === "locked";
	const want =
		contract.wantId && !locked ? (
			<ContractWant contract={contract} id={contract.wantId} title={title} />
		) : null;
	if ((locked || state === "offered") && board) {
		return (
			<BoardAction
				contract={contract}
				full={full}
				locked={locked}
				onTake={actions.onTake}
				pending={pending}
				signedIn={viewer !== null}
				state={state}
			>
				{want}
			</BoardAction>
		);
	}
	if (locked) {
		return (
			<LockPanel
				action={contract.plusOnly ? <PlusLink /> : null}
				steps={lockStepsOf(contract)}
			/>
		);
	}
	if (!viewer) {
		return null;
	}
	if (state === "ready") {
		return (
			<ClaimButton
				busy={pending}
				className="w-full bg-success text-background hover:bg-success/90"
				contracts={[contract]}
				nowMs={nowMs}
				onClaim={actions.onClaim}
				size="lg"
			>
				{pending ? "Claiming…" : "Claim Reward"}
			</ClaimButton>
		);
	}
	if (!isRunning(state)) {
		return null;
	}
	return (
		<div className="flex flex-col gap-2 empty:hidden">
			<ChallengeContractButton contract={contract} title={title} />
			{want}
			{/* Daily contracts and campaigns run on their own: nothing to give up. */}
			{board && contract.dropFeeCents !== null ? (
				<DropAction
					contract={contract}
					credits={viewer.credits}
					late={state === "late"}
					onDrop={actions.onDrop}
					title={title}
				/>
			) : null}
		</div>
	);
}

/** What a contract is called everywhere: its name, or a daily's objective. */
export function contractTitle(contract: HubContract): string {
	const [first] = contract.tasks;
	return isSolo(contract) && first
		? (first.label ?? describeRule(first.rule, first.goal).sentence)
		: contract.name;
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
	full = null,
	isNew = false,
	onOpen,
	publicView = false,
}: {
	contract: HubContract;
	nowMs: number;
	viewer: ContractsHub["viewer"];
	actions: HubActions;
	/** Why no more can be taken now, or null while there is a free place. */
	full?: string | null;
	/** It came since the player's last visit (#1559). */
	isNew?: boolean;
	/** Its name is a button that opens it (your own profile, #3638). */
	onOpen?: (contract: HubContract) => void;
	/** On a profile, for everyone: nothing about what to claim or to pay. */
	publicView?: boolean;
}) {
	const state = displayState(contract, nowMs);
	const open = isOpen(state);
	const locked = state === "locked";
	const waiting = state === "offered" || locked;
	const solo = isSolo(contract);
	const title = contractTitle(contract);
	const pending = actions.pending.includes(contract.id);
	const art = contract.pack ?? contract.campaign;
	const fee = entryFeeLine(contract);

	return (
		<article
			aria-label={title}
			className={cn(
				"relative flex flex-col overflow-hidden rounded-2xl",
				FRAME[state],
				// The contract the player took stands out from the ones on offer.
				state === "active" &&
					takesFromBoard(contract) &&
					"ring-(--kind)/50 ring-2",
				!open && "opacity-90"
			)}
			style={kindVars(contract.kind)}
		>
			<div className="flex items-start justify-between gap-2 pr-2 pl-4 max-[19rem]:flex-wrap">
				<div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
					<KindTab className={cn(locked && TONED)} contract={contract} />
					<Stars level={contract.tier ? 0 : contract.level} />
					{isNew ? <NewMark /> : null}
				</div>
				<div className="flex shrink-0 items-center gap-1 pt-1.5">
					<TierStamp contract={contract} />
					{locked ? <LockBadge className="mt-0.5 mr-1" /> : null}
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
				{art ? <PackArt pack={art} /> : null}
				<div>
					<h3
						className={cn(
							"text-balance font-display font-extrabold uppercase leading-[1.05]",
							solo ? "text-lg" : "text-xl"
						)}
					>
						{onOpen ? (
							<button
								className="text-left uppercase underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => onOpen(contract)}
								type="button"
							>
								{title}
							</button>
						) : (
							title
						)}
					</h3>
					{contract.author && !solo ? (
						<p className="text-muted-foreground text-xs">
							From {contract.author}
						</p>
					) : null}
					{contract.sponsor ? (
						<p className="text-muted-foreground text-xs">
							Sponsored by{" "}
							<Link
								className="underline underline-offset-2 hover:text-foreground"
								href={contract.sponsor.href as Route}
							>
								{contract.sponsor.name}
							</Link>
						</p>
					) : null}
				</div>
				<CardBody contract={contract} nowMs={nowMs} state={state} />
				<div
					className={cn("mt-auto space-y-2 pt-1 empty:hidden", locked && TONED)}
				>
					<RewardRow rewards={contract.rewards} />
					{fee ? (
						<p className="text-sm tabular-nums">
							<CurrencyText>{fee}</CurrencyText>
						</p>
					) : null}
				</div>
				<MainAction
					actions={actions}
					contract={contract}
					full={full}
					nowMs={nowMs}
					pending={pending}
					state={state}
					title={title}
					viewer={viewer}
				/>
			</div>

			<div className="border-t px-4 py-3">
				<TimeStrip
					contract={contract}
					nowMs={nowMs}
					publicView={publicView}
					state={state}
				/>
			</div>

			<RuleDetails contract={contract}>
				{viewer && contract.kind === "quest" && isRunning(state) ? (
					<ReportAction
						contract={contract}
						onReport={actions.onReport}
						title={title}
					/>
				) : null}
			</RuleDetails>
		</article>
	);
}
