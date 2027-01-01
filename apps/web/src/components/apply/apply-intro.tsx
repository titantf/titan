import { cardDesignerApplicationsOpen } from "@hype/contracts/card-designers";
import {
	type StaffPosition,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { CardArt } from "@/components/site/card-art";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { APPLY_PAGES, previewHref } from "@/config/apply-pages";

import { AdminAfterModerator } from "./admin-after-moderator";
import { ROLES, type RoleInfo } from "./staff-roles";

type PositionState = Record<
	StaffPosition,
	{
		canApply: boolean;
		/** Requirements met (#500); absent from older servers. */
		eligibility?: { eligible: boolean; met: number; total: number };
		reason: string | null;
	}
> | null;

/** Card picture per position (public/art, see CardArt). */
const ROLE_ART: Record<StaffPosition, string> = {
	admin: "/art/site/server.svg",
	"card-designer": "/art/tf2/paint-team-spirit.webp",
	hero: "/art/tf2/service-medal.webp",
	moderator: "/art/site/staff.svg",
};

type RoleState = NonNullable<PositionState>[StaffPosition] | undefined;

/** "4 of 6 requirements met", under the apply button. */
function RequirementsLine({ state }: { state: RoleState }) {
	const e = state?.eligibility;
	if (!e || e.total === 0) {
		return null;
	}
	return (
		<p
			className={cn(
				"text-xs",
				e.eligible ? "text-success" : "text-muted-foreground"
			)}
		>
			{e.eligible
				? "You meet every requirement."
				: `${e.met} of ${e.total} requirements met. Open the form to see what's left.`}
		</p>
	);
}

/** Staff can't apply for most roles, but can preview the form (#1360). */
function PreviewLink({ role }: { role: RoleInfo }) {
	return (
		<Link
			className={buttonVariants({ size: "sm", variant: "outline" })}
			href={previewHref(role.position, null)}
		>
			Preview the form
		</Link>
	);
}

/** Apply button, the reason the viewer can't apply, or sign in. */
function ApplyAction({
	moderatorOpen,
	role,
	staff,
	state,
}: {
	moderatorOpen: boolean;
	role: RoleInfo;
	staff: boolean;
	state: RoleState;
}) {
	if (state && role.position === "admin" && !(staff || state.canApply)) {
		return <AdminAfterModerator canApply={moderatorOpen} />;
	}
	if (!state) {
		return (
			<SteamSignInButton
				callbackURL={APPLY_PAGES[role.position].path}
				label="Sign in to apply"
				size="default"
			/>
		);
	}
	if (!state.canApply) {
		return (
			<div className="space-y-2">
				<p className="rounded-xl bg-tint px-3 py-2 text-muted-foreground text-sm">
					{state.reason}
				</p>
				{staff ? <PreviewLink role={role} /> : null}
			</div>
		);
	}
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap gap-2">
				<Link
					className={buttonVariants()}
					href={APPLY_PAGES[role.position].path}
				>
					Apply for {role.title.toLowerCase()}
				</Link>
				{staff ? <PreviewLink role={role} /> : null}
			</div>
			<RequirementsLine state={state} />
		</div>
	);
}

/**
 * One position: who may apply, what it is, who it suits and its apply button.
 * `wide` lays the card out in two halves (Hero, under the two staff roles).
 */
function RoleCard({
	moderatorOpen,
	role: r,
	staff,
	state,
	wide = false,
}: {
	/** The viewer can apply for moderator (the admin card links there). */
	moderatorOpen: boolean;
	role: RoleInfo;
	staff: boolean;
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
					"group @container relative space-y-2 p-5 pr-28",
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
				{/* Sized by the room next to the picture, so "Moderator" never splits. */}
				<h2 className="@min-[16.5rem]:text-4xl font-display font-extrabold text-[1.375rem] uppercase leading-none">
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
					<ApplyAction
						moderatorOpen={moderatorOpen}
						role={r}
						staff={staff}
						state={state}
					/>
				</div>
			</div>
		</section>
	);
}

/**
 * The two staff roles side by side, and Hero (a community title, not staff)
 * and card designer, while its applications are open, across the full width
 * under them.
 */
export function RoleCards({
	positions,
	staff = false,
}: {
	positions: PositionState;
	/** The viewer is staff: every card offers the preview (#1360). */
	staff?: boolean;
}) {
	const designersOpen = cardDesignerApplicationsOpen(new Date());
	const shown = ROLES.filter(
		(r) => r.position !== "card-designer" || designersOpen
	);
	return (
		<div className="grid gap-3 md:grid-cols-2">
			{shown.map((r) => (
				<RoleCard
					key={r.position}
					moderatorOpen={positions?.moderator.canApply ?? false}
					role={r}
					staff={staff}
					state={positions?.[r.position]}
					wide={r.position === "hero" || r.position === "card-designer"}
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
						<span className="font-display font-extrabold text-3xl text-muted-foreground leading-none">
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
			hours on Titan servers. You can back up to{" "}
			{SUPPORT_RULES.maxActiveSupports} candidates at a time. Staff can't back
			anyone, because they make the decision.
		</p>
	);
}
