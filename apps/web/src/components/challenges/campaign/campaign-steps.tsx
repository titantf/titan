"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { TrophyIcon } from "lucide-react";
import { type CSSProperties, useState } from "react";

import { LocalTime } from "@/components/contracts-hub/hub-clock";
import { Num } from "@/components/core/num";
import { StepLink, StepMarker } from "@/components/steps/step-marker";
import {
	foldWindow,
	STATE_WORDS,
	type StepView,
	stepsLeft,
} from "@/components/steps/step-model";
import { StepPreview } from "@/components/steps/step-preview";

import { RewardTile } from "../reward-tile";
import {
	bonusEarned,
	bonusGoal,
	type Campaign,
	type CampaignStep,
	hasBonus,
	plusWords,
	rewardWords,
} from "./campaign-model";
import { PlusTile, RewardWords, StepReward, TrophyMark } from "./step-reward";
import { RuleChips, stepRuleNotes } from "./step-rules";

/** The colour of the rings and bars: titan blue. */
const ACCENT = {
	"--kind": "var(--brand)",
	"--step": "var(--brand)",
} as CSSProperties;

/** The step's place in words, for a locked step with no date. */
const afterWords = (n: number) => (n > 1 ? `Opens after step ${n - 1}` : "");

/** What a campaign step shows in the shared step pieces (and the preview). */
function viewOf(step: CampaignStep): StepView {
	const c = step.challenge;
	const paid = c.rewards.length > 0;
	return {
		classes: c.rules?.classes ?? [],
		detail: "",
		goal: step.goal,
		id: c.id,
		notes: stepRuleNotes(c.rules),
		progress: step.progress,
		reward: null,
		rewardLarge: paid ? <RewardWords rewards={c.rewards} /> : null,
		sentence: c.description?.trim() || c.name || "",
		state: step.state,
		title: c.name ?? "Hidden step",
		unlockAt: c.locked ? c.unlockAt : null,
	};
}

/** The count, "Done" or when it opens: the row's progress words. */
function Status({
	step,
	n,
	nowMs,
	waiting,
}: {
	step: CampaignStep;
	n: number;
	nowMs: number;
	waiting: boolean;
}) {
	if (step.state === "done") {
		return <span className="font-medium text-success">Done</span>;
	}
	if (step.state === "locked") {
		const at = step.challenge.locked ? step.challenge.unlockAt : null;
		if (at) {
			return (
				<span className="text-destructive">
					Opens <LocalTime date={at} nowMs={nowMs} />
				</span>
			);
		}
		return (
			<span className="text-muted-foreground">
				{waiting ? "Locked" : afterWords(n) || "Opens later"}
			</span>
		);
	}
	if (step.goal <= 0) {
		return null;
	}
	return (
		<span className="tabular-nums">
			<Num value={step.progress} />
			<span className="text-muted-foreground">
				/<Num value={step.goal} />
			</span>
		</span>
	);
}

function StepRow({
	bonus,
	step,
	n,
	total,
	link,
	nowMs,
	onOpen,
	waiting,
}: {
	/** The campaign has a bonus. */
	bonus: boolean;
	step: CampaignStep;
	n: number;
	total: number;
	/** Draw the line down to the next step (a sequence). */
	link: boolean;
	nowMs: number;
	onOpen: () => void;
	/** The whole campaign is locked, and its head says why. */
	waiting: boolean;
}) {
	const c = step.challenge;
	const current = step.state === "current";
	const share = step.goal > 0 ? Math.min(1, step.progress / step.goal) : 0;
	return (
		<li className="flex gap-3">
			<div className="flex w-7 shrink-0 flex-col items-center gap-1 pt-3">
				<StepMarker
					goal={step.goal}
					n={n}
					progress={step.progress}
					state={step.state}
				/>
				{link ? <StepLink solid={step.state === "done"} /> : null}
			</div>
			<div className={cn("min-w-0 flex-1", link ? "pb-3" : "pb-0")}>
				<button
					aria-haspopup="dialog"
					className={cn(
						"flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
						current ? "bg-tint" : "hover:bg-tint",
						step.state === "done" && "opacity-60",
						step.state === "locked" && "opacity-75"
					)}
					onClick={onOpen}
					type="button"
				>
					<span
						aria-hidden="true"
						className="w-4 shrink-0 pt-px text-muted-foreground text-sm tabular-nums"
					>
						{n}
					</span>
					<span className="min-w-0 flex-1 space-y-1">
						<span className="sr-only">
							Step {n} of {total}, {STATE_WORDS[step.state]}:{" "}
						</span>
						<span className="flex items-baseline justify-between gap-3">
							<span className="min-w-0 font-semibold text-[15px] leading-5">
								{c.name ?? "Hidden step"}
							</span>
							<span className="hidden shrink-0 text-sm sm:inline">
								<Status n={n} nowMs={nowMs} step={step} waiting={waiting} />
							</span>
						</span>
						{c.description?.trim() ? (
							<span className="line-clamp-2 block whitespace-pre-line text-[13px] text-muted-foreground leading-5">
								{c.description.trim()}
							</span>
						) : null}
						<span className="block text-[13px] sm:hidden">
							<Status n={n} nowMs={nowMs} step={step} waiting={waiting} />
						</span>
						{current && step.goal > 1 ? (
							<span className="block h-1 overflow-hidden rounded-full bg-tint-strong">
								<span
									className="block h-full rounded-full bg-brand"
									style={{ width: `${Math.round(share * 100)}%` }}
								/>
							</span>
						) : null}
						<RuleChips rules={c.rules} />
					</span>
					<StepReward
						bonus={bonus}
						paid={step.state === "done"}
						rewards={c.rewards}
					/>
				</button>
			</div>
		</li>
	);
}

/** One bonus reward: its picture with its name and amount under it. */
const BONUS_REWARD = "flex w-20 flex-col items-end gap-1 text-right sm:w-28";

/** The bonus, always last and set apart: what it needs and what it pays. */
function BonusRow({ campaign }: { campaign: Campaign }) {
	const earned = bonusEarned(campaign);
	const { rewards, plusMonths } = campaign.set;
	return (
		<div className="mt-6 flex items-center gap-3 rounded-xl px-1 py-2">
			<TrophyMark earned={earned} quality={rewards[0]?.quality ?? null} />
			<div className="min-w-0 flex-1">
				<p className="font-display font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
					Bonus
				</p>
				<p className="font-semibold text-[15px] leading-5">
					{bonusGoal(campaign)}
				</p>
				<p
					className={cn(
						"text-[13px]",
						earned ? "font-medium text-success" : "text-muted-foreground"
					)}
				>
					{earned
						? "Bonus earned"
						: stepsLeft(campaign.done, campaign.bonusTarget)}
				</p>
			</div>
			<ul
				aria-label="Bonus rewards"
				className="flex max-w-[60%] flex-col items-end gap-2 sm:flex-row sm:flex-wrap sm:items-start sm:justify-end"
			>
				{rewards.map((r) => (
					<li className={BONUS_REWARD} key={`${r.itemId}:${r.quantity}`}>
						<RewardTile reward={r} size={44} tint />
						<span className="text-xs leading-4">{rewardWords(r)}</span>
					</li>
				))}
				{plusMonths > 0 ? (
					<li className={BONUS_REWARD}>
						<PlusTile />
						<span className="text-xs leading-4">{plusWords(plusMonths)}</span>
					</li>
				) : null}
			</ul>
		</div>
	);
}

/**
 * Every step of the open campaign as one row with its own reward, then the
 * bonus. A sequence draws the line from step to step; a campaign in any
 * order has none. Long campaigns fold their done steps into one line.
 * A row opens the step preview, which walks the other steps too.
 */
export function CampaignSteps({
	campaign,
	nowMs,
	onStepLeaderboard,
}: {
	campaign: Campaign;
	nowMs: number;
	onStepLeaderboard: (id: string) => void;
}) {
	const [all, setAll] = useState(false);
	const [openAt, setOpenAt] = useState<number | null>(null);
	const { steps, ordered, set } = campaign;
	const views = steps.map(viewOf);
	const [from, to] = all
		? [0, steps.length]
		: foldWindow(views.map((v) => v.state));
	const folded = from;
	if (steps.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">
				This campaign has no steps yet.
			</p>
		);
	}
	return (
		<div style={ACCENT}>
			{folded > 0 ? (
				<button
					className="mb-2 ml-10 rounded-md px-1 py-1 text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
					onClick={() => setAll(true)}
					type="button"
				>
					{folded} done, show
				</button>
			) : null}
			<ol aria-label={`Steps of ${set.name}`}>
				{steps.slice(from, to).map((step, i) => (
					<StepRow
						bonus={hasBonus(campaign)}
						key={step.challenge.id}
						link={ordered && from + i < to - 1}
						n={from + i + 1}
						nowMs={nowMs}
						onOpen={() => setOpenAt(from + i)}
						step={step}
						total={steps.length}
						waiting={campaign.locked}
					/>
				))}
			</ol>
			{to < steps.length ? (
				<Button
					className="mt-1 ml-8 text-muted-foreground"
					onClick={() => setAll(true)}
					size="sm"
					variant="ghost"
				>
					Show all {steps.length} steps
				</Button>
			) : null}
			{hasBonus(campaign) ? <BonusRow campaign={campaign} /> : null}
			<StepPreview
				accent="var(--brand)"
				actions={(index) => (
					<Button
						onClick={() => {
							const id = steps[index]?.challenge.id;
							if (id) {
								setOpenAt(null);
								onStepLeaderboard(id);
							}
						}}
						size="sm"
						variant="ghost"
					>
						<TrophyIcon aria-hidden="true" />
						Step leaderboard
					</Button>
				)}
				heading={set.name}
				index={openAt}
				nowMs={nowMs}
				onIndex={setOpenAt}
				ordered={ordered}
				steps={views}
			/>
		</div>
	);
}
