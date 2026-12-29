import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon, CheckIcon, LockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { Count, FillBar } from "@/components/contracts-hub/task-bar";
import { CurrencyText } from "@/components/core/currency-amount";
import { TAP_LINE } from "@/lib/tap-area";

import { Padlock } from "./lock-art";
import { type LockStep, nextStep } from "./lock-model";

/** Done or still to do, in front of a line of the checklist. */
function Mark({ done }: { done: boolean }) {
	const Icon = done ? CheckIcon : LockIcon;
	return (
		<span
			className={cn(
				"inline-flex size-5 shrink-0 items-center justify-center rounded-full",
				done
					? "bg-success text-background"
					: "bg-tint-strong text-muted-foreground"
			)}
		>
			<Icon aria-hidden="true" className="size-3" />
			<span className="sr-only">{done ? "Done: " : "Still to do: "}</span>
		</span>
	);
}

/** One requirement: its words, a link to what counts for it, and how far. */
function Need({ marked, step }: { marked: boolean; step: LockStep }) {
	const { count, done, href, text } = step;
	const words = <CurrencyText>{text}</CurrencyText>;
	return (
		<>
			<div className="flex items-start gap-2 font-medium text-sm leading-5">
				{marked ? <Mark done={done} /> : null}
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
			</div>
			{count && !done ? (
				<div className={cn("flex items-center gap-3", marked && "pl-7")}>
					<FillBar
						className="flex-1"
						label={text}
						max={count.need}
						value={count.have}
					/>
					<Count max={count.need} value={count.have} />
				</div>
			) : null}
		</>
	);
}

/**
 * The panel of a locked contract, where the button sits on an open one: the
 * padlock, "Locked", and what opens it with the player's progress and a link
 * to where to earn it. More than one requirement is a checklist. The one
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
					<p className="flex items-baseline justify-between gap-3">
						<span className="font-display font-extrabold text-lg uppercase leading-none">
							Locked
						</span>
						{list ? (
							<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
								{steps.filter((s) => s.done).length} of {steps.length} done
							</span>
						) : null}
					</p>
					{list ? (
						<ul className="space-y-2.5 pt-1">
							{steps.map((step) => (
								<li className="space-y-1.5" key={step.key}>
									<Need marked step={step} />
								</li>
							))}
						</ul>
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
			{step.count ? (
				<Count max={step.count.need} value={step.count.have} />
			) : null}
			{more > 0 ? <span className="shrink-0">+{more} more</span> : null}
		</span>
	);
}
