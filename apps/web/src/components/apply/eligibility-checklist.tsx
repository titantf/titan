import type {
	Eligibility,
	EligibilityCheck,
} from "@hype/contracts/staff-eligibility";
import { Progress } from "@hype/ui/components/progress";
import { cn } from "@hype/ui/lib/utils";
import { CircleCheckIcon, CircleDashedIcon } from "lucide-react";

import { LinkDiscordButton } from "./link-discord-button";

const UNIT: Record<EligibilityCheck["unit"], (n: number) => string> = {
	cases: (n) => String(n),
	days: (n) => `${n} ${n === 1 ? "day" : "days"}`,
	hours: (n) => `${n} h`,
	level: (n) => `Lv ${n}`,
	yes: (n) => (n > 0 ? "Done" : "Not yet"),
};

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
	const pct = c.need > 0 ? Math.min(100, (c.have / c.need) * 100) : 100;
	const Icon = c.met ? CircleCheckIcon : CircleDashedIcon;
	return (
		<li className="flex gap-3 py-3 first:pt-0 last:pb-0">
			<Icon
				aria-hidden
				className={cn(
					"mt-0.5 size-5 shrink-0",
					c.met ? "text-success" : "text-muted-foreground"
				)}
			/>
			<div className="min-w-0 flex-1 space-y-1.5">
				<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
					<p className="font-medium">
						{c.label}
						<span className="sr-only">{c.met ? ": met" : ": not met yet"}</span>
					</p>
					{c.unit === "yes" ? (
						<span
							className={cn(
								"text-xs",
								c.met ? "text-success" : "text-muted-foreground"
							)}
						>
							{UNIT.yes(c.have)}
						</span>
					) : (
						<span className="font-mono text-muted-foreground text-xs tabular-nums">
							{UNIT[c.unit](c.have)} / {UNIT[c.unit](c.need)}
						</span>
					)}
				</div>
				{c.unit === "yes" ? null : (
					<Progress
						aria-label={c.label}
						className={cn(
							"[&_[data-slot=progress-track]]:h-1.5",
							c.met
								? "[&_[data-slot=progress-indicator]]:bg-success"
								: "[&_[data-slot=progress-indicator]]:bg-warning"
						)}
						value={pct}
					/>
				)}
				{brief ? null : (
					<p className="text-muted-foreground text-sm">{c.detail}</p>
				)}
				{c.key === "discord" && !c.met ? <LinkDiscordButton /> : null}
			</div>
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
	const met = e.checks.filter((c) => c.met).length;
	const total = e.checks.length;
	return (
		<section
			aria-labelledby="eligibility-title"
			className={cn(
				"space-y-4 rounded-2xl p-4 sm:p-5",
				e.eligible ? "bg-success/10" : "bg-tint"
			)}
		>
			<div className="flex flex-wrap items-end justify-between gap-2">
				<div className="space-y-1">
					<h2 className="font-semibold text-lg" id="eligibility-title">
						{e.eligible
							? `You meet every ${title.toLowerCase()} requirement`
							: `Requirements for ${title.toLowerCase()}`}
					</h2>
					<p className="text-muted-foreground text-sm">
						{e.eligible
							? "Checked from your account just now. Fill in the form below to apply."
							: "Checked from your account just now. You can read the form, and submit once every check is green."}
					</p>
				</div>
				<span
					className={cn(
						"rounded-full px-2.5 py-1 font-mono text-xs tabular-nums",
						e.eligible ? "bg-success/15 text-success" : "bg-background/60"
					)}
				>
					{met}/{total} met
				</span>
			</div>
			<ul className="divide-y divide-border/60">
				{e.checks.map((c) => (
					<CheckRow check={c} key={c.key} />
				))}
			</ul>
		</section>
	);
}
