"use client";

import { noRewardWords } from "@hype/contracts/challenge-reward-limit";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type CSSProperties, useState } from "react";

import { LocalTime } from "@/components/contracts-hub/hub-clock";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { Num } from "@/components/core/num";
import { StepLink, StepMarker } from "@/components/steps/step-marker";
import { foldWindow, type StepView } from "@/components/steps/step-model";
import { CountStepper } from "@/components/steps/stepper";

import { startsAt } from "../hub-search";
import {
	bonusEarned,
	bonusGoal,
	type Campaign,
	type CampaignStep,
	hasBonus,
	leftWords,
	plusWords,
	stateWords,
	stepSentence,
} from "./campaign-model";
import { LaterRewardTile } from "./later-pictures";
import { RewardAmount } from "./reward-amount";
import { STEP_INNER, STEP_MARK, STEP_ROW } from "./step-grid";
import { objectiveNotes, StepObjectives } from "./step-objectives";
import { PlusTile, RewardWords, StepReward, TrophyMark } from "./step-reward";
import { RuleChips, stepRuleNotes } from "./step-rules";

/* Chunks of their own, loaded when a step first opens. */
const StepPreview = dynamic(
	() => import("@/components/steps/step-preview").then((m) => m.StepPreview),
	{ ssr: false }
);
const StepActions = dynamic(
	() => import("./step-actions").then((m) => m.StepActions),
	{ ssr: false }
);
const FinishersList = dynamic(
	() => import("./finishers-list").then((m) => m.FinishersList),
	{ loading: () => <Skeleton className="h-10" />, ssr: false }
);

/** The colour of the rings and bars: the brand's. */
const ACCENT = {
	"--kind": "var(--brand)",
	"--step": "var(--brand)",
} as CSSProperties;

/** The step's place in words, for a locked step with no date. */
const afterWords = (n: number) => (n > 1 ? `Opens after step ${n - 1}` : "");

/** When a step opens: its own date, or some hours after the start (#2089). */
const opensOn = (c: CampaignStep["challenge"]): string | null =>
	c.locked ? c.unlockAt : (c.opensAt ?? null);

/** The step's reward in the preview. Null: it only counts toward the bonus. */
function largeReward({ rewards }: CampaignStep["challenge"], bonus: boolean) {
	if (rewards.length > 0) {
		return <RewardWords rewards={rewards} />;
	}
	return bonus ? null : (
		<p className="text-muted-foreground">This step has no reward.</p>
	);
}

/** What a campaign step shows in the shared step pieces (and the preview). */
function viewOf(step: CampaignStep, campaign: Campaign): StepView {
	const c = step.challenge;
	return {
		classes: c.rules?.classes ?? [],
		detail: "",
		goal: step.goal,
		id: c.id,
		notes: [
			...objectiveNotes(c),
			...stepRuleNotes(c.rules),
			...(c.rewardLimited ? [noRewardWords(c.rewardLimited)] : []),
		],
		progress: step.progress,
		reward: null,
		rewardLarge: largeReward(c, hasBonus(campaign)),
		sentence: stepSentence(c.name ?? "", c.description?.trim() ?? ""),
		state: step.state,
		title: c.name ?? "Hidden step",
		unlockAt: opensOn(c),
		words: stateWords(campaign.set, step.state),
	};
}

/** The count, "Done" or when it opens: the row's progress words. */
function Status({
	start,
	step,
	n,
	nowMs,
	waiting,
}: {
	/** When the whole campaign starts, while it waits for that. */
	start: string | null;
	step: CampaignStep;
	n: number;
	nowMs: number;
	waiting: boolean;
}) {
	if (step.state === "done") {
		return <span className="font-medium text-success">Done</span>;
	}
	if (step.state === "locked") {
		const at = opensOn(step.challenge);
		// The campaign's head already says when it starts.
		const atStart = at && start && Date.parse(at) === Date.parse(start);
		if (at && !atStart) {
			return (
				<span className="text-muted-foreground">
					Opens <LocalTime date={at} nowMs={nowMs} />
				</span>
			);
		}
		return (
			<span className="text-muted-foreground">
				{waiting || atStart ? "Locked" : afterWords(n) || "Opens later"}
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
	bonusOnly,
	start,
	step,
	n,
	total,
	link,
	nowMs,
	onOpen,
	ordered,
	waiting,
	words,
}: {
	/** The campaign has a bonus. */
	bonus: boolean;
	/** No step has a reward of its own. */
	bonusOnly: boolean;
	/** When the whole campaign starts, while it waits for that. */
	start: string | null;
	step: CampaignStep;
	n: number;
	total: number;
	/** Draw the line down to the next step (a sequence). */
	link: boolean;
	nowMs: number;
	onOpen: () => void;
	/** The steps have to be done in this order: they get their numbers. */
	ordered: boolean;
	/** The whole campaign is locked, and its head says why. */
	waiting: boolean;
	/** The step's state, for screen readers. */
	words: string;
}) {
	const c = step.challenge;
	const current = step.state === "current";
	const status = (
		<Status n={n} nowMs={nowMs} start={start} step={step} waiting={waiting} />
	);
	return (
		<li className={STEP_ROW}>
			<div className={cn(STEP_MARK, "pt-3")}>
				<StepMarker
					goal={step.goal}
					n={ordered ? n : null}
					progress={step.progress}
					state={step.state}
				/>
				{link ? (
					<StepLink
						goal={step.goal}
						progress={step.progress}
						state={step.state}
					/>
				) : null}
			</div>
			<div className={cn("min-w-0 flex-1", link ? "pb-3" : "pb-0")}>
				<button
					aria-haspopup="dialog"
					className={cn(
						STEP_INNER,
						"block w-full space-y-2 rounded-xl py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
						current ? "bg-tint" : "hover:bg-tint",
						// By colour, not by opacity: faded grey text cannot be read.
						(step.state === "done" || step.state === "locked") &&
							"text-muted-foreground"
					)}
					onClick={onOpen}
					type="button"
				>
					<span className="flex items-start gap-3">
						<span className="min-w-0 flex-1 space-y-1">
							<span className="sr-only">
								Step {n} of {total}, {words}:{" "}
							</span>
							<span className="flex items-baseline justify-between gap-3">
								<span className="min-w-0 font-semibold text-[15px] leading-5">
									{c.name ?? "Hidden step"}
								</span>
								<span className="@md:inline hidden shrink-0 text-sm">
									{status}
								</span>
							</span>
							{c.description?.trim() ? (
								<span className="line-clamp-2 block whitespace-pre-line text-[13px] text-muted-foreground leading-5">
									{c.description.trim()}
								</span>
							) : null}
							<span className="block @md:hidden text-[13px]">{status}</span>
							{c.rewardLimited ? (
								<span className="block text-[13px] leading-5">
									{noRewardWords(c.rewardLimited)}
								</span>
							) : null}
							<StepObjectives challenge={c} />
							<RuleChips rules={c.rules} />
						</span>
						<StepReward
							bonus={bonus}
							bonusOnly={bonusOnly}
							paid={step.state === "done" && !c.rewardLimited}
							rewards={c.rewards}
						/>
					</span>
					{/* On its own line: no reward and no word moves its ends (#5267). */}
					{current && step.goal > 1 ? (
						<CountStepper max={step.goal} thin value={step.progress} />
					) : null}
				</button>
			</div>
		</li>
	);
}

/** One bonus reward: its picture with its name and amount under it. */
const BONUS_REWARD =
	"flex flex-col items-start gap-1 @md:w-28 @md:items-end @md:text-right";

/**
 * The bonus, always last and set apart: what it needs and what it pays. On a
 * phone the rewards stand in rows under the goal, not in one tall column.
 */
function BonusRow({ campaign }: { campaign: Campaign }) {
	const earned = bonusEarned(campaign);
	const { rewards, plusMonths } = campaign.set;
	return (
		<div className={cn(STEP_ROW, "mt-6 py-2")}>
			<div className={cn(STEP_MARK, "@md:justify-center @md:pt-0 pt-3.5")}>
				<TrophyMark earned={earned} quality={rewards[0]?.quality ?? null} />
			</div>
			<div
				className={cn(
					STEP_INNER,
					"flex min-w-0 flex-1 flex-wrap @md:flex-nowrap items-center gap-3"
				)}
			>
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
						{leftWords(campaign)}
					</p>
				</div>
				<ul
					aria-label="Bonus rewards"
					className="@md:flex grid @md:w-auto w-full @md:max-w-[60%] grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] @md:flex-wrap items-start @md:justify-end @md:gap-x-4 gap-x-2 gap-y-3"
				>
					{rewards.map((r) => (
						<li className={BONUS_REWARD} key={`${r.itemId}:${r.quantity}`}>
							<LaterRewardTile reward={r} size={44} />
							<span className="text-xs leading-4">
								<RewardAmount reward={r} />
							</span>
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
}: {
	campaign: Campaign;
	nowMs: number;
}) {
	const [all, setAll] = useState(false);
	const [openAt, setOpenAt] = useState<number | null>(null);
	const previewed = useOpenedOnce(openAt !== null);
	const { steps, ordered, set } = campaign;
	const views = steps.map((step) => viewOf(step, campaign));
	const [from, to] = all
		? [0, steps.length]
		: foldWindow(views.map((v) => v.state));
	const folded = from;
	const bonusOnly = steps.every((step) => step.challenge.rewards.length === 0);
	const start = startsAt(set);
	// The server lists no campaign without steps (titan#2000).
	if (steps.length === 0) {
		return null;
	}
	return (
		<div style={ACCENT}>
			{folded > 0 ? (
				<button
					className="mb-2 ml-10 rounded-md px-3 py-1 text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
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
						bonusOnly={bonusOnly}
						key={step.challenge.id}
						link={ordered && from + i < to - 1}
						n={from + i + 1}
						nowMs={nowMs}
						onOpen={() => setOpenAt(from + i)}
						ordered={ordered}
						start={start}
						step={step}
						total={steps.length}
						waiting={campaign.locked}
						words={stateWords(set, step.state)}
					/>
				))}
			</ol>
			{to < steps.length ? (
				<Button
					className="mt-1 ml-10 px-3 text-muted-foreground"
					onClick={() => setAll(true)}
					size="sm"
					variant="ghost"
				>
					Show all {steps.length} steps
				</Button>
			) : null}
			{hasBonus(campaign) ? <BonusRow campaign={campaign} /> : null}
			{previewed ? (
				<StepPreview
					accent="var(--brand)"
					action={(index) => {
						const step = steps[index];
						return step ? <StepActions set={set} step={step} /> : null;
					}}
					heading={set.name}
					index={openAt}
					leaderboard={(index) => {
						// A step that is not open yet has no leaderboard.
						const step = steps[index]?.challenge;
						return step && !(step.locked || start) ? (
							<FinishersList id={step.id} type="challenge" />
						) : null;
					}}
					nowMs={nowMs}
					onIndex={setOpenAt}
					ordered={ordered}
					steps={views}
				/>
			) : null}
		</div>
	);
}
