"use client";

import {
	estimatePace,
	type PaceVerdict,
	shareLeft,
} from "@hype/contracts/contract-time";
import { cn } from "@hype/ui/lib/utils";
import {
	CircleCheckIcon,
	ClockIcon,
	GaugeIcon,
	LockIcon,
	TriangleAlertIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { CurrencyText } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { LocalTime } from "./hub-clock";
import { type DisplayState, fractionDone, ms } from "./hub-model";
import {
	endedLine,
	finishedUnpaid,
	paceLine,
	spanText,
	VERDICT_WORDS,
} from "./hub-words";
import type { HubContract } from "./types";

const VERDICT_TONE: Record<PaceVerdict, string> = {
	behind: "text-destructive",
	"on-pace": "text-success",
	tight: "text-warning",
};

/** The time limit as a fuse: the part still to burn is filled. */
function Fuse({ share, tone }: { share: number; tone: string }) {
	return (
		<div
			aria-hidden="true"
			className="h-1 overflow-hidden rounded-full bg-tint-strong"
		>
			<div
				className={cn("h-full rounded-full", tone)}
				style={{ width: `${Math.max(share * 100, share > 0 ? 1.5 : 0)}%` }}
			/>
		</div>
	);
}

function Lead({
	icon,
	tone,
	children,
	aside,
}: {
	icon: ReactNode;
	tone?: string;
	children: ReactNode;
	aside?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
			<p
				className={cn(
					"flex items-center gap-1.5 font-semibold text-sm tabular-nums [&>svg]:size-4 [&>svg]:shrink-0",
					tone
				)}
			>
				{icon}
				{children}
			</p>
			{aside ? <p className="text-muted-foreground text-xs">{aside}</p> : null}
		</div>
	);
}

interface ClockProps {
	contract: HubContract;
	nowMs: number;
	/** On a profile, for everyone: nothing about what to claim or to pay. */
	publicView: boolean;
}

/** "About 3 h of play left at your pace · On pace". */
function PaceRow({ contract, nowMs, publicView }: ClockProps) {
	const line = paceLine(
		estimatePace({
			deadlineMs: ms(contract.deadline),
			fraction: fractionDone(contract),
			lastProgressAtMs: ms(contract.lastProgressAt),
			nowMs,
			playedSeconds: contract.playedSeconds,
			startedAtMs: ms(contract.startedAt),
		}),
		publicView ? "this" : undefined
	);
	if (!line) {
		return null;
	}
	return (
		<p
			className="flex items-start gap-1.5 text-muted-foreground text-xs"
			title={line.detail ?? undefined}
		>
			<GaugeIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
			<span className="min-w-0">
				{line.text}
				{line.verdict ? (
					<span className={cn("font-semibold", VERDICT_TONE[line.verdict])}>
						{" "}
						· {VERDICT_WORDS[line.verdict]}
					</span>
				) : null}
			</span>
		</p>
	);
}

function Running({ contract, nowMs, publicView }: ClockProps) {
	const end = ms(contract.deadline);
	// A campaign has no start time to measure a pace from.
	const pack = contract.kind === "challenge";
	if (end === null) {
		return pack ? (
			<p className="text-muted-foreground text-xs">
				No end date.
				{publicView
					? null
					: " Every contract in it counts while you play on Titan."}
			</p>
		) : (
			<PaceRow contract={contract} nowMs={nowMs} publicView={publicView} />
		);
	}
	const share = shareLeft(ms(contract.startedAt), end, nowMs);
	return (
		<>
			<Lead
				aside={
					<>
						Ends <LocalTime date={end} nowMs={nowMs} />
					</>
				}
				icon={<ClockIcon aria-hidden="true" />}
			>
				{spanText(end - nowMs)} left
			</Lead>
			<Fuse share={share} tone={share < 0.15 ? "bg-warning" : "bg-(--kind)"} />
			{pack ? null : (
				<PaceRow contract={contract} nowMs={nowMs} publicView={publicView} />
			)}
		</>
	);
}

function Late({ contract, nowMs, publicView }: ClockProps) {
	const deadline = ms(contract.deadline) ?? nowMs;
	const graceEnd = ms(contract.graceEndsAt) ?? nowMs;
	return (
		<>
			<Lead
				icon={<TriangleAlertIcon aria-hidden="true" />}
				tone="text-destructive"
			>
				Late by {spanText(nowMs - deadline)}
			</Lead>
			<Fuse
				share={shareLeft(deadline, graceEnd, nowMs)}
				tone="bg-destructive"
			/>
			{publicView ? (
				<p className="text-muted-foreground text-xs">
					{spanText(graceEnd - nowMs)} left to finish it before it ends.
				</p>
			) : (
				<p className="text-muted-foreground text-xs">
					Finish within {spanText(graceEnd - nowMs)}. After that a late fee of{" "}
					<Credits cents={contract.lateFeeCents} /> is charged and the contract
					ends. Once finished it is never charged
					{contract.lateUnpaid
						? ", but a Workshop contract finished late pays nothing."
						: "."}
				</p>
			)}
		</>
	);
}

/** What a finished contract still needs, or why it pays nothing. */
function readyLine(unpaid: boolean, publicView: boolean): string | null {
	if (publicView) {
		return unpaid
			? "Finished after the time limit, so this Workshop contract pays nothing."
			: null;
	}
	return unpaid
		? "Finished after the time limit, so this Workshop contract pays nothing. Claiming only closes it. No late fee is charged."
		: "Claim it here or in game with !contracts. A finished contract is never charged a late fee.";
}

function Ready({ contract, publicView }: Omit<ClockProps, "nowMs">) {
	const unpaid = finishedUnpaid(contract);
	const line = readyLine(unpaid, publicView);
	return (
		<>
			<Lead
				icon={
					unpaid ? (
						<TriangleAlertIcon aria-hidden="true" />
					) : (
						<CircleCheckIcon aria-hidden="true" />
					)
				}
				tone={unpaid ? "text-destructive" : "text-success"}
			>
				{contract.completedAt ? (
					<RelativeTime date={contract.completedAt} prefix="Finished" />
				) : (
					"Finished"
				)}
			</Lead>
			{line ? <p className="text-muted-foreground text-xs">{line}</p> : null}
		</>
	);
}

function offerEndLine(
	contract: HubContract,
	offerEnd: number | null,
	nowMs: number
): string | null {
	if (contract.kind === "challenge") {
		// A pack starts on its own once it opens: its end is the set's end.
		const end = offerEnd ?? ms(contract.deadline);
		if (end === null) {
			return "No end date.";
		}
		return `Ends in ${spanText(end - nowMs)}. `;
	}
	if (offerEnd === null) {
		return null;
	}
	const left = spanText(offerEnd - nowMs);
	return contract.guildContractId
		? `Your guild's pick for ${left} more. `
		: `On the Contract market for ${left} more. `;
}

function Waiting({
	contract,
	nowMs,
}: {
	contract: HubContract;
	nowMs: number;
}) {
	const offerEnd = ms(contract.offerEndsAt);
	const limit =
		contract.timeLimitSeconds === null
			? null
			: spanText(contract.timeLimitSeconds * 1000);
	return (
		<>
			{contract.status === "locked" ? (
				<Lead icon={<LockIcon aria-hidden="true" />}>
					<CurrencyText>{contract.lockedReason ?? "Locked"}</CurrencyText>
				</Lead>
			) : null}
			<p className="text-muted-foreground text-xs">
				{offerEndLine(contract, offerEnd, nowMs)}
				{limit ? `Time limit once it starts: ${limit}.` : null}
			</p>
		</>
	);
}

/**
 * The clock of a card, for the state it is in: time left against the limit
 * and the estimate while running, what being late costs, when to claim by.
 */
export function TimeStrip({
	contract,
	state,
	nowMs,
	publicView = false,
}: {
	contract: HubContract;
	state: DisplayState;
	nowMs: number;
	/** On a profile, for everyone: nothing about what to claim or to pay. */
	publicView?: boolean;
}) {
	let body: ReactNode;
	if (state === "active") {
		body = (
			<Running contract={contract} nowMs={nowMs} publicView={publicView} />
		);
	} else if (state === "late") {
		body = <Late contract={contract} nowMs={nowMs} publicView={publicView} />;
	} else if (state === "ready") {
		body = <Ready contract={contract} publicView={publicView} />;
	} else if (state === "claimed" && finishedUnpaid(contract)) {
		body = (
			<p className="text-muted-foreground text-xs">
				Closed without pay: it was finished after the time limit.
			</p>
		);
	} else if (state === "claimed") {
		body = (
			<p className="text-muted-foreground text-xs">
				{contract.claimedAt ? (
					<RelativeTime
						date={contract.claimedAt}
						prefix={
							contract.kind === "quest" || contract.kind === "challenge"
								? "Paid out"
								: "Claimed"
						}
					/>
				) : (
					"Claimed"
				)}
			</p>
		);
	} else if (state === "ended") {
		body = (
			<p className="text-muted-foreground text-xs">
				<CurrencyText>{endedLine(contract)}</CurrencyText>
			</p>
		);
	} else {
		body = <Waiting contract={contract} nowMs={nowMs} />;
	}
	return <div className="space-y-1.5">{body}</div>;
}
