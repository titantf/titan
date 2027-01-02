import { partSegments } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { Count } from "@/components/contracts-hub/task-bar";
import { CurrencyText } from "@/components/core/currency-amount";
import { DoneMark } from "@/components/steps/done-mark";
import { CountStepper, DoneStepper, Stepper } from "@/components/steps/stepper";
import { TAP_LINE } from "@/lib/tap-area";

import { Padlock } from "./lock-art";
import { type LockStep, nextStep } from "./lock-model";

const segmentsOf = (steps: readonly LockStep[]) =>
	partSegments(steps.map(({ count, done, key }) => ({ count, done, id: key })));

/**
 * One requirement: its words, a link to what counts for it, and how far. One
 * of a list is `marked`, with its count on its line and a thin bar.
 */
function Need({ marked, step }: { marked: boolean; step: LockStep }) {
	const { count, done, href, text } = step;
	const words = <CurrencyText>{text}</CurrencyText>;
	return (
		<>
			<div className="flex items-start gap-2 font-medium text-sm leading-5">
				{marked ? <DoneMark done={done} /> : null}
				{href && !done ? (
					<Link
						className={cn(
							"min-w-0 underline decoration-foreground/35 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring",
							TAP_LINE
						)}
						href={href as Route}
					>
						{words}
						{/* The word joiner keeps the arrow on the line of the last word. */}
						<span className="whitespace-nowrap">
							{"\u2060"}
							<ArrowRightIcon
								aria-hidden="true"
								className="ml-1 inline size-3.5 align-[-0.125em]"
							/>
						</span>
					</Link>
				) : (
					<span className={cn("min-w-0", done && "text-muted-foreground")}>
						{words}
					</span>
				)}
				{marked && count && !done ? (
					<span className="ml-auto shrink-0 pl-1">
						<Count max={count.need} value={count.have} />
					</span>
				) : null}
			</div>
			{count && !done ? (
				<div className="flex items-center gap-3">
					<CountStepper
						className="flex-1"
						label={text}
						max={count.need}
						thin={marked}
						value={count.have}
					/>
					{marked ? null : <Count max={count.need} value={count.have} />}
				</div>
			) : null}
		</>
	);
}

/**
 * The panel of a locked contract, where the button sits on an open one: the
 * padlock, "Locked", and what opens it with the player's progress and a link
 * to where to earn it. More than one requirement is a checklist under a bar
 * with a segment for each, in any order, so without numbers (#5177). The one
 * locked look of the site (#4896): every Contracts tab uses it. It takes
 * its colour from `--kind`.
 */
export function LockPanel({
	action,
	className,
	note,
	steps,
	style,
}: {
	/** What opens it right here: a price to pay, Titan+. */
	action?: ReactNode;
	className?: string;
	/** A short line under the requirements. */
	note?: ReactNode;
	steps: readonly LockStep[];
	style?: CSSProperties;
}) {
	const list = steps.length > 1;
	return (
		<div
			className={cn(
				"flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-[color-mix(in_oklab,var(--kind)_12%,var(--card))] p-3.5",
				className
			)}
			data-lock-panel=""
			style={style}
		>
			<div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
				<Padlock className="size-10" />
				<div className="min-w-0 flex-1 space-y-1.5">
					<p className="font-display font-extrabold text-lg uppercase leading-none">
						Locked
					</p>
					{list ? (
						<>
							<DoneStepper segments={segmentsOf(steps)} />
							<ul className="space-y-2.5 pt-1.5">
								{steps.map((step) => (
									<li className="space-y-1.5" key={step.key}>
										<Need marked step={step} />
									</li>
								))}
							</ul>
						</>
					) : (
						steps.map((step) => (
							<Need key={step.key} marked={false} step={step} />
						))
					)}
					{note ? (
						<p className="text-muted-foreground text-xs">{note}</p>
					) : null}
				</div>
			</div>
			{action}
		</div>
	);
}

/** The bar of a lock line. The words next to it say the same. */
function LineBar({ steps }: { steps: readonly LockStep[] }) {
	const [first] = steps;
	if (steps.length > 1) {
		return (
			<Stepper
				className="w-20 shrink-0"
				room={4}
				segments={segmentsOf(steps)}
				thin
			/>
		);
	}
	return first?.count ? (
		<CountStepper
			className="w-20 shrink-0"
			max={first.count.need}
			room={4}
			thin
			value={first.count.have}
		/>
	) : null;
}

/**
 * The same in one line, for a row or a small card: what is missing first, how
 * far it is, and how much more there is. No link: a row is a button itself.
 */
export function LockLine({
	className,
	steps,
}: {
	className?: string;
	steps: readonly LockStep[];
}) {
	const { more, step } = nextStep(steps);
	if (!step) {
		return null;
	}
	return (
		<span
			className={cn(
				"flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-xs",
				className
			)}
		>
			<span className="min-w-0">
				<span className="sr-only">Locked: </span>
				<CurrencyText>{step.text}</CurrencyText>
			</span>
			<span className="flex shrink-0 items-center gap-2 empty:hidden">
				<LineBar steps={steps} />
				{step.count ? (
					<Count max={step.count.need} value={step.count.have} />
				) : null}
			</span>
			{more > 0 ? <span className="shrink-0">+{more} more</span> : null}
		</span>
	);
}
