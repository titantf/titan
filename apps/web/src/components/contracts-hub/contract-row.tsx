"use client";

import { Dialog, DialogContent, DialogTitle } from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useState } from "react";

import { LockBadge } from "@/components/contract-lock/lock-art";
import { lockStepsOf } from "@/components/contract-lock/lock-model";
import { LockLine } from "@/components/contract-lock/lock-panel";
import { CurrencyText } from "@/components/core/currency-amount";
import { NewMark } from "@/components/site/new-mark";

import { ClaimButton } from "./claim-button";
import { contractTitle, PinButton } from "./contract-card";
import { type DisplayState, displayState, isOpen } from "./hub-model";
import { clockLine, nextReward } from "./hub-sections";
import { KindTab, kindVars, Stars } from "./kind-meta";
import { PlusLink } from "./plus-link";
import { RewardRow } from "./reward-row";
import { TakeAction } from "./take-action";
import { entryFeeLine, takesFromBoard } from "./take-words";
import { FillBar } from "./task-bar";
import type { HubActions, HubContract } from "./types";

/** What a row's bar counts: the score, the one task, or the tasks done. */
export function progressOf(contract: HubContract): {
	max: number;
	value: number;
} {
	const { mode, score, scoreGoal, tasks } = contract;
	if (mode === "score") {
		return { max: scoreGoal, value: score };
	}
	const [only] = tasks;
	return tasks.length === 1 && only
		? { max: only.goal, value: only.progress }
		: {
				max: tasks.length,
				value: tasks.filter((t) => t.progress >= t.goal).length,
			};
}

/** How far a running contract is, as one short bar. */
function RowProgress({ contract }: { contract: HubContract }) {
	return (
		<FillBar
			className="h-1.5 w-24"
			label="Progress"
			{...progressOf(contract)}
		/>
	);
}

/** The entry fee of a contract that has one (#214). */
function EntryFeeNote({ contract }: { contract: HubContract }) {
	const fee = entryFeeLine(contract);
	return fee ? (
		<span>
			<CurrencyText>{fee}</CurrencyText>
		</span>
	) : null;
}

/** Its kind, how hard it is, and that it is new. */
function RowKind({
	contract,
	isNew,
	locked,
}: {
	contract: HubContract;
	isNew: boolean;
	locked: boolean;
}) {
	return (
		<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
			<KindTab
				className={cn("rounded-md", locked && "saturate-[.35]")}
				contract={contract}
			/>
			<Stars level={contract.tier ? 0 : contract.level} />
			{isNew ? <NewMark /> : null}
		</div>
	);
}

/** Its clock, or what a locked one waits for, and its entry fee. */
function RowClock({
	contract,
	nowMs,
	state,
}: {
	contract: HubContract;
	nowMs: number;
	state: DisplayState;
}) {
	return (
		<p
			className={cn(
				"mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums",
				state === "late" && "text-destructive"
			)}
		>
			{state === "locked" ? (
				<LockLine steps={lockStepsOf(contract)} />
			) : (
				<CurrencyText>{clockLine(contract, nowMs)}</CurrencyText>
			)}
			<EntryFeeNote contract={contract} />
		</p>
	);
}

/**
 * One contract as a row of the list (#990): what it is, what it pays next, its
 * clock and its one action. The name opens the whole card in a window, a
 * drawer from the bottom on a phone; a contract is given up there.
 */
export function ContractRow({
	actions,
	card,
	contract,
	full,
	isNew = false,
	nowMs,
	signedIn,
}: {
	actions: HubActions;
	/** The contract's own card, for the window. */
	card: ReactNode;
	contract: HubContract;
	/** Why no more can be taken now, or null while there is a free place. */
	full: string | null;
	isNew?: boolean;
	nowMs: number;
	signedIn: boolean;
}) {
	const [open, setOpen] = useState(false);
	const state = displayState(contract, nowMs);
	const title = contractTitle(contract);
	const pending = actions.pending.includes(contract.id);
	const locked = state === "locked";
	const running = state === "active" || state === "late";
	// The same rule as on the card: only what the player holds can be tracked.
	const trackable =
		signedIn && (running || state === "ready") && contract.kind !== "challenge";
	let action: ReactNode = null;
	if (state === "offered" && takesFromBoard(contract)) {
		action = (
			<TakeAction
				compact
				contract={contract}
				full={full}
				onTake={actions.onTake}
				pending={pending}
				signedIn={signedIn}
				state={state}
			/>
		);
	} else if (locked && contract.plusOnly) {
		action = <PlusLink compact />;
	} else if (state === "ready" && signedIn) {
		action = (
			<ClaimButton
				aria-label={`Claim ${title}`}
				busy={pending}
				className="bg-success text-background hover:bg-success/90"
				contracts={[contract]}
				onClaim={actions.onClaim}
				size="sm"
			>
				{pending ? "Claiming…" : "Claim"}
			</ClaimButton>
		);
	}
	return (
		<article
			aria-label={title}
			className={cn(
				"flex w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border-(--kind) border-l-4 bg-card py-3 pr-3 pl-4",
				!isOpen(state) && "opacity-90"
			)}
			style={kindVars(contract.kind)}
		>
			{locked ? <LockBadge /> : null}
			<div className="min-w-0 flex-1 basis-56">
				<RowKind contract={contract} isNew={isNew} locked={locked} />
				<h3 className="mt-1.5">
					<button
						className="text-left font-display font-extrabold text-lg uppercase leading-tight underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						onClick={() => setOpen(true)}
						type="button"
					>
						{title}
					</button>
				</h3>
				<RowClock contract={contract} nowMs={nowMs} state={state} />
				{running ? (
					<div className="mt-2">
						<RowProgress contract={contract} />
					</div>
				) : null}
			</div>
			<RewardRow className="min-w-0" rewards={nextReward(contract)} />
			{action || trackable ? (
				<div className="ml-auto flex shrink-0 items-center gap-1">
					{trackable ? (
						<PinButton
							contract={contract}
							onPin={actions.onPin}
							title={title}
						/>
					) : null}
					{action}
				</div>
			) : null}
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent>
					<DialogTitle className="sr-only">{title}</DialogTitle>
					{card}
				</DialogContent>
			</Dialog>
		</article>
	);
}
