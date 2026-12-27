"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	ChevronsUpIcon,
	ClockIcon,
	DicesIcon,
	PackageIcon,
	TicketIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type CSSProperties, useRef } from "react";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { fromBasic } from "@/components/items/preview/preview-from";
import { RewardItem } from "@/components/items/reward-item";

import { currencyRewards } from "./adapters/shared";
import {
	isUnified,
	type StampState,
	toUnified,
	useCardFlip,
	useStamp,
} from "./contract-card-state";
import { formatCountdown, useMinuteNow } from "./contract-countdown";
import {
	clampProgress,
	DIFFICULTY_LABEL,
	fileNumber,
	formatCount,
	progressPercent,
	segmentsFor,
} from "./contract-math";
import type { ContractCardData, ContractReward } from "./types";
import {
	type ContractRewardLine,
	hasBar,
	SOURCE_LABEL,
	sourceId,
	type UnifiedContract,
} from "./unified";
import "@/contracts.css";

/** Item chips shown before "+N more". */
const MAX_ITEMS = 3;

const titleCase = (s: string) =>
	s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;

function CurrencyChip({ line }: { line: ContractRewardLine }) {
	switch (line.kind) {
		case "credits":
			return (
				<li className="ct-chip" data-kind="credits">
					<CreditsIcon className="size-3.5" />
					{formatCount(line.amount)}
					<span className="sr-only"> credits</span>
				</li>
			);
		case "xp":
			return (
				<li className="ct-chip" data-kind="xp">
					<ChevronsUpIcon aria-hidden="true" />
					{formatCount(line.amount)} XP
				</li>
			);
		case "passXp":
			return (
				<li className="ct-chip" data-kind="pass">
					<TicketIcon aria-hidden="true" />
					{formatCount(line.amount)} pass XP
				</li>
			);
		default:
			return (
				<li className="ct-chip" data-kind="gems">
					{line.amount > 0 ? (
						<CurrencyAmount
							amount={line.amount}
							currency="gems"
							iconClassName="size-3.5"
						/>
					) : (
						<>
							<GemsIcon className="size-3.5" />
							{line.label ?? "Gems"}
						</>
					)}
				</li>
			);
	}
}

const itemName = (line: ContractRewardLine) => {
	const name = line.label ?? (line.kind === "crate" ? "Crate" : "Item");
	return line.amount > 1 ? `${formatCount(line.amount)}x ${name}` : name;
};

/** An item with its picture and preview card; a crate says only its name. */
function ItemChip({ line }: { line: ContractRewardLine }) {
	return (
		<li className="ct-chip" data-kind="item">
			{line.itemId && line.label ? (
				<RewardItem
					item={{
						...fromBasic({ ...line, name: line.label }),
						count: line.amount,
						description: line.description,
					}}
					label={itemName(line)}
				/>
			) : (
				<>
					<PackageIcon aria-hidden="true" />
					{itemName(line)}
				</>
			)}
		</li>
	);
}

/**
 * Rewards as small chips; marked paid once the contract is done. Takes the
 * daily/weekly reward object or the feed's reward lines.
 */
export function RewardChips({
	reward,
	paid = false,
	className,
}: {
	reward: ContractReward | ContractRewardLine[];
	paid?: boolean;
	className?: string;
}) {
	const lines = Array.isArray(reward) ? reward : currencyRewards(reward);
	const money = lines.filter((l) => l.kind !== "item" && l.kind !== "crate");
	const items = lines.filter((l) => l.kind === "item" || l.kind === "crate");
	const shown = items.slice(0, MAX_ITEMS);
	const rest = items.slice(MAX_ITEMS);
	if (lines.length === 0) {
		return null;
	}
	return (
		<ul
			aria-label={paid ? "Rewards, paid" : "Rewards"}
			className={cn("ct-rewards", className)}
			data-paid={paid ? "" : undefined}
		>
			{money.map((l) => (
				<CurrencyChip key={`${l.kind}-${l.label ?? ""}`} line={l} />
			))}
			{shown.map((l, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the same item can repeat
				<ItemChip key={`${l.itemId ?? l.label}-${i}`} line={l} />
			))}
			{rest.length > 0 ? (
				<li
					className="ct-chip"
					data-kind="more"
					title={rest.map(itemName).join(", ")}
				>
					+{rest.length} more
					<span className="sr-only">: {rest.map(itemName).join(", ")}</span>
				</li>
			) : null}
			{paid ? (
				<li className="ct-paid">
					<CheckIcon aria-hidden="true" />
					Paid
				</li>
			) : null}
		</ul>
	);
}

/** The segmented bar, filled in the difficulty colour. */
function ContractBar({ contract }: { contract: UnifiedContract }) {
	const { goal, progress, title, unit } = contract;
	const now = clampProgress(progress, goal);
	const pct = progressPercent(progress, goal);
	const text = `${formatCount(now)} of ${formatCount(goal)}${unit ? ` ${unit}` : ""}`;
	return (
		<div className="ct-progress">
			<div
				aria-label={`${title} progress`}
				aria-valuemax={goal}
				aria-valuemin={0}
				aria-valuenow={now}
				aria-valuetext={text}
				className="ct-bar"
				role="progressbar"
				style={{ "--ct-seg": segmentsFor(goal) } as CSSProperties}
			>
				<div className="ct-bar-fill" style={{ width: `${pct}%` }} />
			</div>
			<p aria-hidden="true" className="ct-count">
				<span className="ct-count-now">
					<RollingNumber value={Math.max(0, Math.floor(now))} />
				</span>
				<span className="ct-count-of">
					{" / "}
					{formatCount(goal)}
					{unit ? ` ${unit}` : ""}
				</span>
				<span className="ct-count-pct">{pct}%</span>
			</p>
		</div>
	);
}

/** "Ends in 7h 12m", live each minute. */
function TimeLeft({ expiresAt }: { expiresAt: string }) {
	const now = useMinuteNow();
	const left = formatCountdown(Date.parse(expiresAt) - now);
	return (
		<p className="ct-ends">
			<ClockIcon aria-hidden="true" />
			<time dateTime={expiresAt} suppressHydrationWarning>
				{left ? `Ends in ${left}` : "Ending now"}
			</time>
		</p>
	);
}

/** The one button: a handler when given, else a link to the old page. */
function ActionSlot({
	contract,
	onAction,
	onReroll,
	busy,
}: {
	contract: UnifiedContract;
	onAction?: (c: UnifiedContract) => void;
	onReroll?: () => void;
	busy: boolean;
}) {
	const { action, detailHref, title } = contract;
	if (action.kind === null) {
		return action.label ? <p className="ct-hint">{action.label}</p> : null;
	}
	const label = `${action.label}: ${title}`;
	if (action.kind === "reroll") {
		const run = onReroll ?? (onAction ? () => onAction(contract) : undefined);
		if (!run) {
			return null;
		}
		return (
			<Button
				aria-label={`Reroll ${title}`}
				busy={busy}
				className="ct-reroll"
				onClick={run}
				size="xs"
				variant="ghost"
			>
				<DicesIcon aria-hidden="true" className="ct-dice" />
				{action.label}
			</Button>
		);
	}
	const variant = action.kind === "open" ? "outline" : "default";
	if (onAction) {
		return (
			<Button
				aria-label={label}
				busy={busy}
				className="ct-action"
				onClick={() => onAction(contract)}
				size="xs"
				variant={variant}
			>
				<CurrencyText>{action.label}</CurrencyText>
			</Button>
		);
	}
	if (!detailHref) {
		return null;
	}
	return (
		<Link
			aria-label={label}
			className={cn(buttonVariants({ size: "xs", variant }), "ct-action")}
			href={detailHref as Route}
		>
			<CurrencyText>{action.label}</CurrencyText>
		</Link>
	);
}

/** The goal under the objective: the bar, or the bare goal when it has none. */
function ContractGoal({ view }: { view: UnifiedContract }) {
	if (hasBar(view)) {
		return <ContractBar contract={view} key={view.id} />;
	}
	if (view.goal <= 0) {
		return null;
	}
	return (
		<p className="ct-goal">
			Goal{" "}
			<span className="ct-goal-n">
				{formatCount(view.goal)}
				{view.unit ? ` ${view.unit}` : ""}
			</span>
		</p>
	);
}

/** The grade tab, the kind tag and the file number. */
function ContractHead({
	view,
	tagged,
}: {
	view: UnifiedContract;
	tagged: boolean;
}) {
	const grade = view.difficulty ? DIFFICULTY_LABEL[view.difficulty] : null;
	return (
		<header className="ct-head">
			<span className="ct-tags">
				{grade ? <span className="ct-grade">{grade}</span> : null}
				{tagged ? (
					<span className="ct-source">{SOURCE_LABEL[view.source]}</span>
				) : null}
			</span>
			<span aria-hidden="true" className="ct-file">
				{fileNumber(sourceId(view))}
			</span>
		</header>
	);
}

/** The class and map line, the time left, the goal. */
function ContractDetails({ view }: { view: UnifiedContract }) {
	const meta = [
		view.tf2Class ? titleCase(view.tf2Class) : null,
		view.map ?? null,
	].filter(Boolean);
	const open = view.status === "active" || view.status === "available";
	return (
		<>
			{meta.length > 0 ? <p className="ct-meta">{meta.join(" · ")}</p> : null}
			{open && view.expiresAt ? <TimeLeft expiresAt={view.expiresAt} /> : null}
			<ContractGoal view={view} />
		</>
	);
}

/** The "Complete" or "Expired" stamp on a finished card. */
function ContractStamp({
	view,
	stamp,
}: {
	view: UnifiedContract;
	stamp: StampState;
}) {
	const done = view.status === "done";
	if (!done && view.status !== "expired") {
		return null;
	}
	return (
		<div
			aria-hidden="true"
			className="ct-stamp"
			data-live={stamp.live && done ? "" : undefined}
			// A new key replays the landing.
			key={stamp.live ? `live-${stamp.n}` : "static"}
		>
			<span className="ct-stamp-word">{done ? "Complete" : "Expired"}</span>
		</div>
	);
}

/** The card's name for screen readers: kind, title, grade and state. */
function cardLabel(view: UnifiedContract, tagged: boolean): string {
	const grade = view.difficulty ? DIFFICULTY_LABEL[view.difficulty] : null;
	let statusWord = "";
	if (view.status === "done") {
		statusWord = ", complete";
	} else if (view.status === "expired") {
		statusWord = ", expired";
	} else if (view.status === "available") {
		statusWord = ", available";
	}
	return [tagged ? SOURCE_LABEL[view.source] : null, view.title, grade]
		.filter(Boolean)
		.join(", ")
		.concat(statusWord);
}

/** What the live region says when the stamp lands. */
function landedText(view: UnifiedContract, stamp: StampState): string {
	if (!(stamp.live && view.status === "done")) {
		return "";
	}
	return `${view.title} complete.${view.rewards.length > 0 ? " Rewards paid." : ""}`;
}

/**
 * One contract as a field order: a stamped grade tab and the kind tag, the
 * objective in big type, a segmented bar and the rewards. When it becomes
 * done a "Complete" stamp lands on it (done on load: the stamp is just
 * there); an expired one wears a grey "Expired" stamp. A reroll flips the
 * card over and back with the new contract. Takes a daily/weekly
 * ContractCardData (no kind tag) or any UnifiedContract.
 * Styles: `.ct-card` in contracts.css and contracts-hub.css.
 */
export function ContractCard({
	contract,
	onReroll,
	onAction,
	rerolling = false,
	busy = false,
	showSource,
}: {
	contract: ContractCardData | UnifiedContract;
	/** ContractCardData path: reroll this one. */
	onReroll?: (contract: ContractCardData) => void;
	/** UnifiedContract path: run the action here instead of linking. */
	onAction?: (contract: UnifiedContract) => void;
	rerolling?: boolean;
	busy?: boolean;
	/** The kind tag; on by default for a UnifiedContract. */
	showSource?: boolean;
}) {
	const raw = useRef(contract);
	raw.current = contract;
	const unified = toUnified(contract, Boolean(onReroll));
	const tagged = showSource ?? isUnified(contract);
	const { flip, view } = useCardFlip(unified);
	const stamp = useStamp(view);

	const done = view.status === "done";
	const expired = view.status === "expired";
	const legacyReroll =
		onReroll && !isUnified(raw.current)
			? () => onReroll(raw.current as ContractCardData)
			: undefined;
	const hasRewards = view.rewards.length > 0;
	const hasAction = view.action.kind !== null || view.action.label !== "";

	return (
		<article
			aria-busy={rerolling || busy || flip !== null}
			aria-label={cardLabel(view, tagged)}
			className="ct-card"
			data-complete={done ? "" : undefined}
			data-difficulty={view.difficulty ?? "none"}
			data-expired={expired ? "" : undefined}
			data-flip={flip ?? undefined}
			data-quiet-flat
			data-rerolling={rerolling ? "" : undefined}
			data-source={tagged ? view.source : undefined}
			data-status={view.status}
		>
			<div className="ct-body">
				<ContractHead tagged={tagged} view={view} />
				<h3 className="ct-title">{view.title}</h3>
				<p className="ct-objective">
					<CurrencyText>{view.objective}</CurrencyText>
				</p>
				<ContractDetails view={view} />
				{hasRewards || hasAction ? (
					<div className="ct-foot">
						{hasRewards ? (
							<RewardChips paid={done} reward={view.rewards} />
						) : null}
						<ActionSlot
							busy={busy || rerolling}
							contract={view}
							onAction={onAction}
							onReroll={legacyReroll}
						/>
					</div>
				) : null}
			</div>
			<ContractStamp stamp={stamp} view={view} />
			<span aria-live="polite" className="sr-only" role="status">
				{landedText(view, stamp)}
			</span>
		</article>
	);
}
