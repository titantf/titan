import { PLUS_TIERS } from "@hype/contracts/plus-tiers";
import { type Level, levelsAt } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { Timeline } from "@/components/steps/timeline";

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
 * had Titan+, and where they stand on the timeline of eight crests from one
 * month to five years. Progress only: reaching a tier grants nothing else.
 */
export function PlusLoyalty({ months, active }: PlusLoyaltyProps) {
	const p = plusLoyalty(months);
	const paused = !active && p.tier !== null;
	const { levels } = levelsAt(
		PLUS_TIERS.map((t) => t.months),
		p.months
	);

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

					<Timeline
						className="mt-6 [--tl-min:5rem]"
						label="Loyalty crests"
						noun="Crest"
						stops={PLUS_TIERS.map((t, i) => ({
							...(levels[i] as Level),
							art: (
								<PlusCrest locked={p.months < t.months} size={32} tier={t.id} />
							),
							id: t.id,
							over: <span className="font-semibold">{t.name}</span>,
							under: (
								<>
									<span className="block text-muted-foreground tabular-nums">
										{milestoneLabel(t.months)}
									</span>
									{p.tier?.id === t.id ? (
										<span className="font-semibold">You</span>
									) : null}
									{p.next?.id === t.id
										? `${formatTenure(p.monthsToNext)} to go`
										: null}
								</>
							),
						}))}
					/>
				</div>
			</div>
		</section>
	);
}

/**
 * Your crest, big, on a panel tinted in its metal. Beside the timeline from `lg`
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
							{formatTenure(p.monthsToNext)}
						</strong>{" "}
						to {p.next.name}
					</>
				)}
			</p>
		</div>
	);
}
