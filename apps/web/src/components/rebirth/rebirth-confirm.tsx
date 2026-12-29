"use client";

import type { RebirthPlan, RebirthStatus } from "@hype/contracts/rebirth";
import { planRebirth, rebirthBadgesEarned } from "@hype/contracts/rebirth-plan";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Label } from "@hype/ui/components/label";
import { Spinner } from "@hype/ui/components/spinner";
import { ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { AmountControl } from "@/components/core/amount-control";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { LevelNum } from "@/components/core/num";

import { RebirthMark } from "@/components/rebirth/rebirth-mark";

function Level({
	children,
	count,
	label,
}: {
	children: ReactNode;
	count: number;
	label: string;
}) {
	return (
		<div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
			<span className="text-muted-foreground text-xs">{label}</span>
			<span className="flex items-center gap-1.5 font-display font-extrabold text-2xl tabular-nums leading-none">
				<RebirthMark count={count} size="md" />
				{children}
			</span>
		</div>
	);
}

function Row({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="flex items-center justify-between gap-3">
			<dt className="shrink-0 text-muted-foreground">{label}</dt>
			<dd className="min-w-0 text-right font-semibold tabular-nums">
				{children}
			</dd>
		</div>
	);
}

/** What the picked number does: said again at every change of it. */
function Result({
	plan,
	status,
}: {
	plan: RebirthPlan;
	status: RebirthStatus;
}) {
	const badges = rebirthBadgesEarned(status.count, plan.to);
	return (
		<div className="space-y-2 md:space-y-3" role="status">
			<div className="flex items-center gap-2 rounded-xl bg-tint-strong px-3 py-2 md:py-3">
				<Level count={status.count} label="Your level now">
					<LevelNum value={status.level} />
				</Level>
				<ArrowRightIcon
					aria-label="becomes"
					className="size-5 shrink-0 text-muted-foreground"
					role="img"
				/>
				<Level count={plan.to} label="After">
					<LevelNum value={plan.levelAfter} />
				</Level>
			</div>
			<dl className="space-y-1 rounded-xl bg-muted px-3 py-2 text-sm md:space-y-1.5 md:py-2.5">
				<Row label="XP used">
					<CurrencyAmount amount={plan.spentXp} currency="xp" />
				</Row>
				<Row label="Career XP for good">
					{plan.boost === status.boost
						? `${plan.boost}x, as now`
						: `${status.boost}x to ${plan.boost}x`}
				</Row>
				<Row label="Legendary chests">{plan.chests}</Row>
				<Row label="New badges">
					{badges.length === 0 ? (
						"None"
					) : (
						<span className="flex flex-wrap justify-end gap-1">
							{badges.map((rebirths) => (
								<RebirthMark count={rebirths} key={rebirths} size="sm" />
							))}
						</span>
					)}
				</Row>
			</dl>
		</div>
	);
}

/** How many, and what that number does. */
export function RebirthChoice({
	onTimes,
	pending,
	plan,
	status,
	times,
}: {
	onTimes: (times: number) => void;
	pending: boolean;
	plan: RebirthPlan;
	status: RebirthStatus;
	times: number;
}) {
	const most = (status.plan?.to ?? plan.to) - status.count;
	return (
		<div className="space-y-3 md:space-y-4">
			<div className="space-y-1 md:space-y-1.5">
				<div className="flex items-baseline justify-between gap-3">
					<Label htmlFor="rebirth-times">Rebirths</Label>
					<span className="text-muted-foreground text-sm">
						Your XP pays for {most}
					</span>
				</div>
				<AmountControl
					disabled={pending}
					id="rebirth-times"
					label="How many rebirths"
					limit={most}
					most={most}
					onChange={onTimes}
					value={times}
				/>
			</div>
			<Result plan={plan} status={status} />
			<div className="space-y-1.5">
				<h3 className="font-semibold text-sm">What stays</h3>
				<ul className="list-disc space-y-1 pl-4 text-muted-foreground text-sm marker:text-muted-foreground/60">
					<li>
						Your lifetime level (<LevelNum value={status.lifetimeLevel} />
						), lifetime XP and leaderboard place.
					</li>
					<li>Everything you unlocked with a level.</li>
					<li>Your items, credits, gems, stats, season level and guild XP.</li>
				</ul>
				<p className="text-muted-foreground text-sm">
					Level-up rewards come again on the way up.
				</p>
			</div>
		</div>
	);
}

/**
 * The confirm step (#4587): how many rebirths, what that number does and what
 * stays. `status` is the one the window opened with. A dialog on a desktop; on
 * a phone the shared dialog is a drawer from the bottom, at most half the
 * screen, with the buttons pinned (drawer-phone.css).
 */
export function RebirthConfirm({
	onConfirm,
	onOpenChange,
	onTimes,
	open,
	pending,
	status,
	times,
}: {
	onConfirm: () => void;
	onOpenChange: (open: boolean) => void;
	onTimes: (times: number) => void;
	open: boolean;
	pending: boolean;
	status: RebirthStatus;
	times: number;
}) {
	const plan = planRebirth(status.count, status.xp, times);
	if (!plan) {
		return null;
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>How many rebirths?</DialogTitle>
					<DialogDescription>
						Your level starts over. You can't undo a rebirth.
					</DialogDescription>
				</DialogHeader>
				<RebirthChoice
					onTimes={onTimes}
					pending={pending}
					plan={plan}
					status={status}
					times={times}
				/>
				<DialogFooter className="max-md:flex-row max-md:*:flex-1">
					<Button
						busy={pending}
						onClick={() => onOpenChange(false)}
						variant="outline"
					>
						Cancel
					</Button>
					<Button busy={pending} onClick={onConfirm}>
						{pending ? <Spinner /> : null}
						{times === 1 ? "Rebirth once" : `Rebirth ${times} times`}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
