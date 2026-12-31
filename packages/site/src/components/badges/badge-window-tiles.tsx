"use client";

import { Progress } from "@hype/ui/components/progress";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import { useRef, useState } from "react";

import { prefersReducedMotion } from "@/lib/a11y";

import { type BadgeSheet, type BadgeSheetStep, openStep } from "./badge-sheet";

// The inside of the badge window (#773, #1430), the same for every kind of
// badge: one badge large, with how to earn it and the holder's progress, then
// every level of its kind. A press on a level shows that one large.

/** The large badge (px), on a phone and on a wider screen. */
const BIG = { phone: 128, wide: 168 } as const;

/** Earned or not, in words with a mark. */
function EarnedLine({ step }: { step: BadgeSheetStep }) {
	return (
		<p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-xs tabular-nums max-sm:justify-center">
			{step.earned ? (
				<span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
					<CheckIcon aria-hidden="true" className="size-3.5" />
					Earned
				</span>
			) : (
				<span className="inline-flex items-center gap-1 font-medium">
					<LockIcon aria-hidden="true" className="size-3" />
					Not earned yet
				</span>
			)}
			{step.range ? <span>{step.range}</span> : null}
		</p>
	);
}

/** The holder's place and how far the next level is. */
function HolderProgress({ sheet }: { sheet: BadgeSheet }) {
	if (!(sheet.who && sheet.standing)) {
		return null;
	}
	return (
		<div className="space-y-1.5">
			<p className="text-xs">
				<span className="font-medium">{sheet.who}: </span>
				<span className="text-muted-foreground tabular-nums">
					{sheet.standing}
				</span>
			</p>
			{sheet.percent === null ? null : (
				<Progress
					aria-label="Progress to the next one"
					className="[&_[data-slot=progress-track]]:h-1.5 [&_[data-slot=progress-track]]:bg-background"
					value={sheet.percent}
				/>
			)}
			{sheet.next ? (
				<p className="text-muted-foreground text-xs">{sheet.next}</p>
			) : null}
		</div>
	);
}

/** One badge large: what it is, how to earn it, and the holder's progress. */
function BigBadge({
	sheet,
	step,
}: {
	sheet: BadgeSheet;
	step: BadgeSheetStep;
}) {
	const phone = useIsMobile();
	return (
		<section
			className="flex flex-col items-center gap-3 rounded-2xl bg-muted px-4 py-4 sm:flex-row sm:gap-5"
			data-badge-open={step.key}
		>
			<span
				className={cn(
					"grid shrink-0 place-items-center",
					!step.earned && "opacity-55 grayscale"
				)}
				key={step.key}
			>
				{step.art(phone ? BIG.phone : BIG.wide, true)}
			</span>
			<div className="w-full min-w-0 flex-1 space-y-3">
				<div
					aria-live="polite"
					className="space-y-0.5 max-sm:text-center"
					role="status"
				>
					<h3 className="font-bold text-base">
						{step.name}
						{step.after}
					</h3>
					<EarnedLine step={step} />
				</div>
				<div className="space-y-0.5 text-xs">
					<p className="font-medium">How to earn it</p>
					<p className="text-muted-foreground">{step.how}</p>
					{step.detail ? (
						<p className="text-muted-foreground">{step.detail}</p>
					) : null}
				</div>
				<HolderProgress sheet={sheet} />
			</div>
		</section>
	);
}

/** The corner marks: earned (a tick), and the viewer's own badge. */
function TileCorners({
	earned,
	viewerHere,
}: {
	earned: boolean;
	viewerHere: boolean;
}) {
	return (
		<>
			{earned ? (
				<span
					className="absolute top-1.5 right-1.5 grid size-4 place-items-center rounded-full bg-emerald-500 text-white"
					title="Earned"
				>
					<CheckIcon aria-hidden className="size-3" strokeWidth={3} />
					<span className="sr-only">Earned</span>
				</span>
			) : null}
			{viewerHere ? (
				<span className="absolute top-1.5 left-1.5 rounded-full bg-background px-1.5 font-semibold text-[10px] leading-4">
					You
				</span>
			) : null}
		</>
	);
}

/** Under a tile: the holder's place, or how far the next one is. */
function TileMark({
	here,
	next,
	sheet,
}: {
	here: boolean;
	next: boolean;
	sheet: BadgeSheet;
}) {
	if (here && sheet.who) {
		return (
			<span className="streak-chip wrap-anywhere mx-auto mt-1.5 line-clamp-2 w-fit max-w-full rounded-xl px-2 font-bold text-[11px] leading-tight">
				{sheet.who === "You" ? "You are here" : `${sheet.who} is here`}
			</span>
		);
	}
	return next && sheet.toGo ? (
		<span className="mt-1.5 block font-semibold text-[11px] text-foreground tabular-nums">
			{sheet.toGo}
		</span>
	) : null;
}

function StepTile({
	index,
	onOpen,
	open,
	sheet,
	step,
}: {
	index: number;
	onOpen: () => void;
	/** Shown large above the list. */
	open: boolean;
	sheet: BadgeSheet;
	step: BadgeSheetStep;
}) {
	const here = sheet.current === index;
	const next = sheet.current + 1 === index && Boolean(sheet.toGo);
	return (
		<li
			aria-current={here ? "true" : undefined}
			className="flex min-w-0"
			data-badge-step={step.key}
			data-earned={step.earned ? "" : undefined}
		>
			<button
				aria-pressed={open}
				className={cn(
					"relative flex w-full min-w-0 cursor-pointer flex-col items-center rounded-2xl px-2 pt-3 pb-2.5 text-center outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
					here ? "bg-muted ring-2 ring-ring/60" : "bg-muted/40",
					next && "ring-1 ring-border",
					open && !here && "bg-muted ring-1 ring-foreground/40"
				)}
				onClick={onOpen}
				type="button"
			>
				<TileCorners
					earned={step.earned}
					viewerHere={sheet.viewerAt === index}
				/>
				<span
					className={cn(
						"grid h-12 place-items-center",
						!step.earned && "opacity-35 grayscale"
					)}
				>
					{step.art(48, false)}
				</span>
				<span
					className={cn(
						"mt-1.5 line-clamp-2 max-w-full font-bold text-xs",
						!step.earned && "text-muted-foreground"
					)}
				>
					{step.name}
					{step.after}
				</span>
				{step.lines.map((line) => (
					<span
						className="text-[11px] text-muted-foreground tabular-nums leading-tight"
						key={line}
					>
						{line}
					</span>
				))}
				<TileMark here={here} next={next} sheet={sheet} />
			</button>
		</li>
	);
}

/** Columns by how many tiles a group has, so a short list fills its row. */
function gridOf(tiles: number): string {
	if (tiles <= 4) {
		return "grid-cols-2 sm:grid-cols-4";
	}
	if (tiles % 6 === 0) {
		return "grid-cols-3 sm:grid-cols-6";
	}
	return tiles % 4 === 0
		? "grid-cols-2 sm:grid-cols-4"
		: "grid-cols-3 sm:grid-cols-5";
}

interface TileGroup {
	items: [BadgeSheetStep, number][];
	name: string;
}

function groupsOf(steps: readonly BadgeSheetStep[]): TileGroup[] {
	const groups: TileGroup[] = [];
	for (const [index, step] of steps.entries()) {
		const name = step.group ?? "";
		const last = groups.at(-1);
		if (last?.name === name) {
			last.items.push([step, index]);
		} else {
			groups.push({ items: [[step, index]], name });
		}
	}
	return groups;
}

/** The whole window under its title; keep it keyed by what was pressed. */
export function BadgeSheetView({ sheet }: { sheet: BadgeSheet }) {
	const [picked, setPicked] = useState<string | null>(null);
	const box = useRef<HTMLDivElement>(null);
	const openKey = picked ?? openStep(sheet);
	const step = sheet.steps.find((s) => s.key === openKey);
	const groups = groupsOf(sheet.steps);
	const show = (key: string) => {
		setPicked(key);
		// The large badge is at the top, maybe far above a long list.
		box.current?.closest("[data-slot=dialog-content]")?.scrollTo({
			behavior: prefersReducedMotion() ? "auto" : "smooth",
			top: 0,
		});
	};
	return (
		<div className="min-w-0 space-y-4" ref={box}>
			{step ? <BigBadge sheet={sheet} step={step} /> : null}
			{step?.extra}
			{sheet.steps.length > 1
				? groups.map((group) => (
						<section key={group.name}>
							{groups.length > 1 ? (
								<h3 className="mb-2 font-semibold text-muted-foreground text-xs">
									{group.name}
								</h3>
							) : null}
							<ul className={cn("grid gap-2", gridOf(group.items.length))}>
								{group.items.map(([s, index]) => (
									<StepTile
										index={index}
										key={s.key}
										onOpen={() => show(s.key)}
										open={s.key === openKey}
										sheet={sheet}
										step={s}
									/>
								))}
							</ul>
						</section>
					))
				: null}
			{sheet.extra}
		</div>
	);
}
