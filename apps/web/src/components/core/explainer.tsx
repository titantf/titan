import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface ExplainerStep {
	/** A small drawing of the step (about 4.5rem tall). Decorative. */
	art: ReactNode;
	/** One short line. If it needs two sentences, it needs another step. */
	text: string;
	title: string;
}

/**
 * "How X works" as a few numbered steps, each a small drawing with a title
 * and one line, joined by a rail so they read as one flow. It stays one
 * column at every width, so it fits a side column or sits beside an
 * `ExplainerFigure`.
 */
export function ExplainerSteps({
	steps,
	className,
}: {
	steps: ExplainerStep[];
	className?: string;
}) {
	return (
		<ol className={cn("space-y-1", className)}>
			{steps.map((step, i) => (
				<li className="relative flex gap-3 pb-3 last:pb-0" key={step.title}>
					{i < steps.length - 1 ? (
						<span
							aria-hidden="true"
							className="absolute top-[4.75rem] bottom-0 left-9 w-0.5 rounded-full bg-foreground/10"
						/>
					) : null}
					<div
						aria-hidden="true"
						className="relative flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-tint"
					>
						{step.art}
						<span className="absolute top-1 left-1 flex size-4 items-center justify-center rounded-full bg-foreground font-semibold text-[0.625rem] text-background tabular-nums">
							{i + 1}
						</span>
					</div>
					<div className="min-w-0 self-center">
						<p className="font-semibold text-sm leading-tight">{step.title}</p>
						<p className="mt-0.5 text-muted-foreground text-xs leading-snug">
							{step.text}
						</p>
					</div>
				</li>
			))}
		</ol>
	);
}

/**
 * The one big drawing of an explainer, above or beside its steps: a plain
 * inline SVG with its parts labelled inside it (the Anatomy way, no library).
 * The drawing carries its own text alternative (`role="img"` and
 * `aria-label`); the caption is one short line everybody reads.
 */
export function ExplainerFigure({
	children,
	caption,
	className,
}: {
	/** The drawing. */
	children: ReactNode;
	caption: string;
	className?: string;
}) {
	return (
		<figure className={cn("space-y-2", className)}>
			<div className="flex justify-center rounded-xl bg-tint px-3 py-4">
				{children}
			</div>
			<figcaption className="text-muted-foreground text-xs leading-snug">
				{caption}
			</figcaption>
		</figure>
	);
}

export interface ExplainerFact {
	icon: LucideIcon;
	text: string;
	tone?: "muted" | "warning";
}

/** The small print as chips: one icon and a few words each. */
export function ExplainerFacts({
	facts,
	label,
}: {
	facts: ExplainerFact[];
	/** A short lead-in above the chips, such as "Never used". */
	label?: string;
}) {
	return (
		<div className="space-y-1.5">
			{label ? (
				<p className="font-medium text-muted-foreground text-xs">{label}</p>
			) : null}
			<ul className="flex flex-wrap gap-1.5">
				{facts.map(({ icon: Icon, text, tone = "muted" }) => (
					<li
						className={cn(
							"flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs",
							tone === "warning"
								? "bg-warning/15 text-foreground"
								: "bg-tint text-foreground"
						)}
						key={text}
					>
						<Icon
							aria-hidden="true"
							className={cn(
								"size-3.5 shrink-0",
								tone === "warning" ? "text-warning" : "text-muted-foreground"
							)}
						/>
						{text}
					</li>
				))}
			</ul>
		</div>
	);
}
