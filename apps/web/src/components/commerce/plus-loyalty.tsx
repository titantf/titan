import { PLUS_TIERS, type PlusTier } from "@hype/contracts/plus-tiers";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { crestTint, PlusCrest } from "./plus-crest";
import {
	formatTenure,
	milestoneLabel,
	type PlusLoyalty as PlusLoyaltyState,
	plusLoyalty,
} from "./plus-loyalty-model";

export interface PlusLoyaltyProps {
	/** Titan+ is running right now. */
	active: boolean;
	/** Whole months with Titan+, from the server (Plus status `loyalty`). */
	months: number;
}

/**
 * Plus page section for a signed-in player: their crest, how long they have
 * had Titan+, and where they stand on the ladder of eight crests from one
 * month to five years. Progress only: reaching a tier grants nothing else.
 */
export function PlusLoyalty({ months, active }: PlusLoyaltyProps) {
	const p = plusLoyalty(months);
	const paused = !active && p.tier !== null;

	return (
		<section
			aria-labelledby="plus-loyalty-title"
			className="overflow-hidden rounded-xl bg-tint"
			data-testid="plus-loyalty"
		>
			<div className="grid lg:grid-cols-[250px_1fr]">
				<Hero loyalty={p} paused={paused} />

				<div className="min-w-0 p-5 sm:p-6">
					<p className="font-medium text-muted-foreground text-xs uppercase tracking-wider">
						Loyalty crests
					</p>
					<h2
						className="mt-1 font-bold font-display text-xl tracking-tight"
						id="plus-loyalty-title"
					>
						The longer you stay, the higher your crest
					</h2>
					<p className="mt-1 max-w-xl text-muted-foreground text-sm">
						Every month with Titan+ counts, however you pay. A break pauses your
						climb but never resets it. Months count as you use them: time paid
						in advance and the free trial are not included.
					</p>

					<Ladder loyalty={p} />
					<PhoneList loyalty={p} />
				</div>
			</div>
		</section>
	);
}

/**
 * Your crest, big, on a panel tinted in its metal. Beside the ladder from `lg`
 * only: on a tablet the eight crests need the whole width (#5073).
 */
function Hero({
	loyalty: p,
	paused,
}: {
	loyalty: PlusLoyaltyState;
	paused: boolean;
}) {
	const shown = p.tier;
	const panelStyle = {
		"--crest-tint": crestTint(shown?.id ?? "steel"),
	} as CSSProperties;
	return (
		<div
			className={cn(
				"relative flex flex-col items-center gap-3 border-b px-6 py-7 text-center lg:border-r lg:border-b-0",
				shown
					? "bg-[color-mix(in_srgb,var(--crest-tint)_18%,var(--card))]"
					: "bg-muted/40"
			)}
			style={panelStyle}
		>
			{shown?.id === "titan" && !paused ? (
				<div
					aria-hidden
					className="plus-titan-wash pointer-events-none absolute inset-0 opacity-15"
				/>
			) : null}
			<PlusCrest
				className="relative drop-shadow-[0_6px_10px_rgb(0_0_0/0.18)]"
				locked={!shown}
				paused={paused}
				size={128}
				tier={shown?.id ?? "steel"}
				title={shown ? `Titan+ ${shown.name} crest` : "No crest yet"}
			/>
			<div className="relative space-y-1">
				<p className="font-black font-display text-2xl uppercase leading-none tracking-tight">
					{shown ? shown.name : "No crest yet"}
				</p>
				<p className="text-muted-foreground text-sm">
					{formatTenure(p.months)} with Titan+
				</p>
			</div>
			<HeroProgress loyalty={p} paused={paused} />
		</div>
	);
}

function HeroProgress({
	loyalty: p,
	paused,
}: {
	loyalty: PlusLoyaltyState;
	paused: boolean;
}) {
	if (!p.next) {
		return (
			<p className="relative max-w-52 text-xs">
				{paused
					? "Paused at the top. Renew to wear it in full colour."
					: "The top crest. Thank you for five years and counting."}
			</p>
		);
	}
	const plural = p.monthsToNext === 1 ? "" : "s";
	return (
		<div className="relative w-full max-w-52 space-y-1.5">
			<div
				aria-label={`Progress to ${p.next.name}`}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={Math.round(p.stepProgress * 100)}
				className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
				role="progressbar"
			>
				<div
					className="h-full rounded-full bg-foreground/80"
					style={{ width: `${Math.max(4, p.stepProgress * 100)}%` }}
				/>
			</div>
			<p className="text-xs">
				{paused ? (
					`Paused. Renew and you carry on from ${formatTenure(p.months)}.`
				) : (
					<>
						<strong className="font-semibold">
							{p.monthsToNext} month{plural}
						</strong>{" "}
						to {p.next.name}
					</>
				)}
			</p>
		</div>
	);
}

/** 0 to 1 along the track, which runs from the first crest's centre to the last one's. */
export function trackFill(loyalty: PlusLoyaltyState): number {
	const n = PLUS_TIERS.length;
	const at = loyalty.tier ? loyalty.tier.index - 1 : -1;
	if (at < 0) {
		return 0;
	}
	if (at >= n - 1) {
		return 1;
	}
	return (at + loyalty.stepProgress) / (n - 1);
}

function stepLabel(tier: PlusTier, months: number): string {
	if (months >= tier.months) {
		return "Unlocked";
	}
	const left = tier.months - months;
	return `${left} month${left === 1 ? "" : "s"} to go`;
}

/** Desktop and tablet: eight crests on a track that fills up to you. */
function Ladder({ loyalty: p }: { loyalty: PlusLoyaltyState }) {
	return (
		<div className="relative mt-6 hidden md:block">
			<div
				aria-hidden
				className="absolute top-[22px] right-[calc(100%/16)] left-[calc(100%/16)] h-[3px] rounded-full bg-foreground/10"
			>
				<div
					className="h-full rounded-full bg-foreground/70 transition-[width] duration-700"
					style={{ width: `${trackFill(p) * 100}%` }}
				/>
			</div>
			<ol aria-label="Loyalty crests" className="relative grid grid-cols-8">
				{PLUS_TIERS.map((t) => {
					const reached = p.months >= t.months;
					const isCurrent = p.tier?.id === t.id;
					return (
						<li
							aria-current={isCurrent ? "step" : undefined}
							className="flex flex-col items-center gap-1.5 px-1 pb-2"
							data-tier={t.id}
							key={t.id}
						>
							<span
								className={cn(
									"grid size-[46px] place-items-center rounded-full bg-card",
									isCurrent &&
										"ring-2 ring-foreground ring-offset-2 ring-offset-card"
								)}
							>
								<PlusCrest
									className={cn(!reached && "opacity-90")}
									locked={!reached}
									size={40}
									tier={t.id}
								/>
							</span>
							<span
								className={cn(
									"font-semibold text-xs",
									!reached && "text-muted-foreground"
								)}
							>
								{t.name}
							</span>
							<span className="text-[11px] text-muted-foreground tabular-nums">
								{milestoneLabel(t.months)}
							</span>
							<span
								className={cn(
									"text-[10px] uppercase tracking-wide",
									isCurrent ? "font-semibold" : "text-muted-foreground",
									!(isCurrent || p.next?.id === t.id) && "invisible"
								)}
							>
								{isCurrent ? "You" : stepLabel(t, p.months)}
							</span>
						</li>
					);
				})}
			</ol>
		</div>
	);
}

/** Phones: the same ladder as a list. */
function PhoneList({ loyalty: p }: { loyalty: PlusLoyaltyState }) {
	return (
		<ol
			aria-label="Loyalty crests"
			className="mt-5 divide-y rounded-lg bg-tint md:hidden"
		>
			{PLUS_TIERS.map((t) => {
				const reached = p.months >= t.months;
				const isCurrent = p.tier?.id === t.id;
				return (
					<li
						aria-current={isCurrent ? "step" : undefined}
						className={cn(
							"flex items-center gap-3 px-3 py-2.5",
							isCurrent && "bg-foreground/[0.05]"
						)}
						key={t.id}
					>
						<PlusCrest locked={!reached} size={36} tier={t.id} />
						<div className="min-w-0 flex-1">
							<p className="flex items-baseline gap-2 font-semibold text-sm">
								{t.name}
								<span className="font-normal text-muted-foreground text-xs tabular-nums">
									after {formatTenure(t.months)}
								</span>
								{isCurrent ? (
									<span className="ml-auto font-medium text-[10px] uppercase tracking-wide">
										You
									</span>
								) : null}
							</p>
							{reached ? null : (
								<p className="text-muted-foreground text-xs">
									{stepLabel(t, p.months)}
								</p>
							)}
						</div>
						{reached && !isCurrent ? (
							<CheckIcon aria-label="Unlocked" className="size-4 shrink-0" />
						) : null}
					</li>
				);
			})}
		</ol>
	);
}
