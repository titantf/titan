"use client";

import "./secret-santa.css";

import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon, CheckIcon, ClockIcon } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useShownZone } from "@/hooks/use-viewer-zone";

import {
	SANTA_HREF,
	type SantaStep,
	santaCardView,
	santaCardWhen,
} from "./card-view";
import { SANTA_PALETTE } from "./palette";
import { SantaGift3D } from "./santa-gift-3d";
import { useSantaState, useServerNow } from "./use-santa";

const STEP_DOT: Record<SantaStep["state"], string> = {
	done: "bg-[var(--sd-pine)] text-white",
	next: "border border-current/30 text-muted-foreground",
	now: "bg-[var(--sd-wax)] text-white ring-2 ring-[var(--sd-wax)]/30",
};

/** The viewer's way through the event: gift in, matched, opening day. */
function StepTrack({ steps }: { steps: SantaStep[] }) {
	return (
		<ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
			{steps.map((step, index) => (
				<li
					aria-current={step.state === "now" ? "step" : undefined}
					className={cn(
						"inline-flex items-center gap-1.5",
						step.state === "next" ? "text-muted-foreground" : "font-semibold"
					)}
					key={step.label}
				>
					<span
						aria-hidden="true"
						className={cn(
							"grid size-4 place-items-center rounded-full font-bold text-[10px]",
							STEP_DOT[step.state]
						)}
					>
						{step.state === "done" ? (
							<CheckIcon className="size-3" strokeWidth={3} />
						) : (
							index + 1
						)}
					</span>
					<span>
						{step.label}
						<span className="sr-only">
							{step.state === "done" ? ", done" : ""}
						</span>
					</span>
				</li>
			))}
		</ol>
	);
}

/**
 * Home page card: this year's Secret Santa while it runs, with the viewer's
 * part and one action: join, see the gift, open it. It reads the page's
 * state (the same cache entry), so it moves on by itself. Nothing renders
 * when no event is running.
 */
export function SantaRailCard() {
	const headingId = useId();
	const query = useSantaState(null);
	const state = query.data;
	const now = useServerNow(state?.now ?? new Date(0).toISOString());
	const zone = useShownZone();
	const view = state ? santaCardView(state, zone) : null;
	if (!(state?.event && view)) {
		return null;
	}
	const paper =
		state.viewer?.outgoing?.paper ?? state.viewer?.incoming?.paper ?? "candy";
	return (
		<section
			aria-labelledby={headingId}
			className="sd overflow-hidden rounded-2xl bg-muted/60"
			style={SANTA_PALETTE}
		>
			<div className="sd-desk flex items-end gap-3 px-4 pt-4">
				<div className="min-w-0 flex-1 space-y-2 pb-10">
					<p className="sd-desk-soft font-bold text-[11px] uppercase tracking-[0.18em]">
						December {state.event.year}
					</p>
					<h2
						className="font-display font-extrabold text-[28px] uppercase leading-[0.9]"
						id={headingId}
					>
						Secret Santa
					</h2>
					<p
						className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 font-semibold text-xs"
						suppressHydrationWarning
					>
						<ClockIcon aria-hidden="true" className="size-3.5" />
						{santaCardWhen(state, now)}
					</p>
				</div>
				<SantaGift3D
					className="shrink-0 self-center [--p3-size:6.5rem]"
					paper={paper}
					phase={view.shake ? "waiting" : "still"}
					sealed={view.sealed}
				/>
			</div>
			<div className="space-y-3 p-4">
				{view.steps.length > 0 ? <StepTrack steps={view.steps} /> : null}
				<p className="text-sm">{view.line}</p>
				{view.action === "signin" ? (
					<SteamSignInButton
						callbackURL={SANTA_HREF}
						className="w-full rounded-full"
						label="Sign in to join"
						size="default"
					/>
				) : (
					<Link
						className={cn(
							buttonVariants({ size: "default" }),
							"w-full gap-1.5 rounded-full"
						)}
						href={view.action.href}
					>
						{view.action.label}
						<ArrowRightIcon aria-hidden="true" className="size-4" />
					</Link>
				)}
			</div>
		</section>
	);
}
