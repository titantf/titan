import {
	type StaffPosition,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { CardArt } from "@/components/site/card-art";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

import { ROLES, type RoleInfo } from "./staff-roles";

type PositionState = Record<
	StaffPosition,
	{ canApply: boolean; reason: string | null }
> | null;

/** Card picture per position (public/art, see CardArt). */
const ROLE_ART: Record<StaffPosition, string> = {
	admin: "/art/site/server.svg",
	hero: "/art/tf2/service-medal.webp",
	moderator: "/art/site/staff.svg",
};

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
			<p className="rounded-xl bg-tint px-3 py-2 text-muted-foreground text-sm">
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
				"flex flex-col overflow-hidden rounded-2xl bg-card",
				wide && "md:col-span-2 md:flex-row"
			)}
		>
			<div
				className={cn(
					"group relative space-y-2 p-5 pr-28",
					r.tone.soft,
					wide && "md:w-1/2"
				)}
			>
				<CardArt
					className="absolute top-4 right-4 bg-background/40"
					src={ROLE_ART[r.position]}
				/>
				<span
					className={cn(
						"inline-flex rounded-full px-2.5 py-1 font-display font-extrabold text-xs uppercase tracking-wide",
						r.tone.fill
					)}
				>
					{r.apply}
				</span>
				<h2 className="font-display font-extrabold text-4xl uppercase leading-none">
					{r.title}
				</h2>
				<p className="text-[15px]">{r.focus}</p>
			</div>
			<div className={cn("flex flex-1 flex-col gap-4 p-5", wide && "md:w-1/2")}>
				<div className="space-y-2">
					<p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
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
		art: "/art/site/clipboard.svg",
		body: "Your answers go to staff only. You also write a short public pitch for players.",
		title: "Apply",
	},
	{
		art: "/art/drawn/bubble.webp",
		body: `For ${SUPPORT_RULES.windowDays} days, players who know you can back you, or tell staff a concern in private.`,
		title: "Players back you",
	},
	{
		art: "/art/site/article.svg",
		body: "Staff read your answers, who backs you and why, and any concerns.",
		title: "Staff review",
	},
	{
		art: "/art/site/gavel.svg",
		body: "You hear back in your application's ticket. Staff make the final call.",
		title: "Decision",
	},
];

export function HowItWorks() {
	return (
		<ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
			{STEPS.map((s, i) => (
				<li className="group space-y-1.5 rounded-2xl bg-tint p-4" key={s.title}>
					<div className="flex items-end justify-between gap-3">
						<span className="font-display font-extrabold text-3xl text-muted-foreground/50 leading-none">
							{i + 1}
						</span>
						<CardArt className="bg-tint" size="sm" src={s.art} />
					</div>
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
