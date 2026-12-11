import type { StaffPosition } from "@hype/contracts/staff-applications";
import { SUPPORT_RULES } from "@hype/contracts/staff-applications";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import type { RoleInfo } from "./staff-roles";
import { ROLES } from "./staff-roles";

type PositionState = Record<
	StaffPosition,
	{ canApply: boolean; reason: string | null }
> | null;

type RoleState = NonNullable<PositionState>[StaffPosition] | undefined;

/** Apply button, the reason the viewer can't apply, or sign in. */
function ApplyAction({ role, state }: { role: RoleInfo; state: RoleState }) {
	if (!state) {
		return (
			<SteamSignInButton
				callbackURL={`/apply?position=${role.position}`}
				label="Sign in to apply"
				size="default"
			/>
		);
	}
	if (!state.canApply) {
		return (
			<p className="bg-tint text-muted-foreground rounded-xl px-3 py-2 text-sm">
				{state.reason}
			</p>
		);
	}
	return (
		<Link
			className={buttonVariants()}
			href={`/apply?position=${role.position}` as Route}
		>
			Apply for {role.title.toLowerCase()}
		</Link>
	);
}

/**
 * One position: who may apply, what it is, who it suits and its apply button.
 * `wide` lays the card out in two halves (Hero, under the two staff roles).
 */
function RoleCard({
	role: r,
	state,
	wide = false,
}: {
	role: RoleInfo;
	state: RoleState;
	wide?: boolean;
}) {
	return (
		<section
			className={cn(
				"bg-card flex flex-col overflow-hidden rounded-2xl",
				wide && "md:col-span-2 md:flex-row"
			)}
		>
			<div className={cn("space-y-2 p-5", r.tone.soft, wide && "md:w-1/2")}>
				<span
					className={cn(
						"font-display inline-flex rounded-full px-2.5 py-1 text-xs font-extrabold tracking-wide uppercase",
						r.tone.fill
					)}
				>
					{r.apply}
				</span>
				<h2 className="font-display text-4xl leading-none font-extrabold uppercase">
					{r.title}
				</h2>
				<p className="text-[15px]">{r.focus}</p>
			</div>
			<div className={cn("flex flex-1 flex-col gap-4 p-5", wide && "md:w-1/2")}>
				<div className="space-y-2">
					<p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
						A good fit if
					</p>
					<ul className="space-y-1.5 text-sm">
						{r.youIf.map((line) => (
							<li className="flex gap-2" key={line}>
								<span
									aria-hidden
									className={cn(
										"mt-1.5 size-1.5 shrink-0 rounded-full",
										r.tone.fill
									)}
								/>
								{line}
							</li>
						))}
					</ul>
				</div>
				<div className="mt-auto">
					<ApplyAction role={r} state={state} />
				</div>
			</div>
		</section>
	);
}

/**
 * The two staff roles side by side, and Hero (a community title, not staff)
 * across the full width under them.
 */
export function RoleCards({ positions }: { positions: PositionState }) {
	return (
		<div className="grid gap-3 md:grid-cols-2">
			{ROLES.map((r) => (
				<RoleCard
					key={r.position}
					role={r}
					state={positions?.[r.position]}
					wide={r.position === "hero"}
				/>
			))}
		</div>
	);
}

const STEPS = [
	{
		body: "Your answers go to staff only. You also write a short public pitch for players.",
		title: "Apply",
	},
	{
		body: `For ${SUPPORT_RULES.windowDays} days, players who know you can back you, or tell staff a concern in private.`,
		title: "Players back you",
	},
	{
		body: "Staff read your answers, who backs you and why, and any concerns.",
		title: "Staff review",
	},
	{
		body: "You hear back in your application's ticket. Staff make the final call.",
		title: "Decision",
	},
];

export function HowItWorks() {
	return (
		<ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
			{STEPS.map((s, i) => (
				<li className="bg-tint space-y-1.5 rounded-2xl p-4" key={s.title}>
					<span className="font-display text-muted-foreground/50 text-3xl leading-none font-extrabold">
						{i + 1}
					</span>
					<p className="font-semibold">{s.title}</p>
					<p className="text-muted-foreground text-sm">{s.body}</p>
				</li>
			))}
		</ol>
	);
}

/** Who may back a candidate, in plain words. */
export function SupportRulesNote() {
	return (
		<p className="text-muted-foreground text-xs">
			To back a candidate your account must be at least{" "}
			{SUPPORT_RULES.minAccountDays} days old with {SUPPORT_RULES.minHours}{" "}
			hours on titan servers. You can back up to{" "}
			{SUPPORT_RULES.maxActiveSupports} candidates at a time. Staff can't back
			anyone, because they make the decision.
		</p>
	);
}
