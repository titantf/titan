import { fullNumber } from "@hype/contracts/number-format";
import type {
	Eligibility,
	EligibilityCheck,
} from "@hype/contracts/staff-eligibility";
import { partSegments } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";

import { DoneMark } from "@/components/steps/done-mark";
import { CountStepper, DoneStepper } from "@/components/steps/stepper";

import { LinkDiscordButton } from "./link-discord-button";

const UNIT: Record<EligibilityCheck["unit"], (n: number) => string> = {
	cases: fullNumber,
	days: (n) => `${fullNumber(n)} ${n === 1 ? "day" : "days"}`,
	hours: (n) => `${fullNumber(n)} h`,
	level: (n) => `Lv ${fullNumber(n)}`,
	yes: (n) => (n > 0 ? "Done" : "Not yet"),
};

/** The word of a yes or no check. A ban is not something still to come (#5376). */
function answerOf(check: EligibilityCheck): string {
	return check.key === "cleanRecord" && !check.met
		? "Banned"
		: UNIT.yes(check.have);
}

/** One segment for each requirement, with how many are met. */
export function ChecksStepper({
	checks,
}: {
	checks: readonly EligibilityCheck[];
}) {
	return (
		<DoneStepper
			segments={partSegments(
				checks.map(({ have, key, met, need }) => ({
					count: { have, need },
					done: met,
					id: key,
				}))
			)}
		/>
	);
}

/**
 * One requirement: pass or fail, the numbers and a bar towards it. `brief`
 * leaves out the explanation (the profile card, #1480).
 */
export function CheckRow({
	brief = false,
	check: c,
}: {
	brief?: boolean;
	check: EligibilityCheck;
}) {
	return (
		<li className="space-y-2 py-3 first:pt-0 last:pb-0">
			<div className="flex gap-3">
				<span className="flex pt-0.5">
					<DoneMark done={c.met} />
				</span>
				<div className="min-w-0 flex-1 space-y-1.5">
					{/* On a phone the count is under every name, not only the long ones. */}
					<div className="flex items-baseline justify-between gap-x-3 gap-y-0.5 max-md:flex-col">
						<p className="font-medium">{c.label}</p>
						{c.unit === "yes" ? (
							<span
								className={cn(
									"shrink-0 text-xs",
									c.met ? "text-success" : "text-muted-foreground"
								)}
							>
								{answerOf(c)}
							</span>
						) : (
							<span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
								{UNIT[c.unit](c.have)} / {UNIT[c.unit](c.need)}
							</span>
						)}
					</div>
					{brief ? null : (
						<p className="text-pretty text-muted-foreground text-sm">
							{c.detail}
						</p>
					)}
					{c.key === "discord" && !c.met ? <LinkDiscordButton /> : null}
				</div>
			</div>
			{/* As wide as the bar over the list (#5267). */}
			{c.unit === "yes" ? null : (
				<CountStepper label={c.label} max={c.need} thin value={c.have} />
			)}
		</li>
	);
}

/**
 * The requirements of a position (#500), checked by the server from the
 * account's real data. `title` is the position ("Moderator").
 */
export function EligibilityChecklist({
	eligibility: e,
	title,
}: {
	eligibility: Eligibility;
	title: string;
}) {
	return (
		<section
			aria-labelledby="eligibility-title"
			className={cn(
				"space-y-4 rounded-2xl p-4 sm:p-5",
				e.eligible ? "bg-success/10" : "bg-tint"
			)}
		>
			<div className="space-y-1">
				<h2 className="font-semibold text-lg" id="eligibility-title">
					{e.eligible
						? `You meet every ${title.toLowerCase()} requirement`
						: `Requirements for ${title.toLowerCase()}`}
				</h2>
				<p className="text-pretty text-muted-foreground text-sm">
					{e.eligible
						? "Checked from your account just now. Fill in the form below to apply."
						: "Checked from your account just now. You can read the form, and submit once every check is green."}
				</p>
			</div>
			<ChecksStepper checks={e.checks} />
			<ul className="divide-y divide-border/60">
				{e.checks.map((c) => (
					<CheckRow check={c} key={c.key} />
				))}
			</ul>
		</section>
	);
}
