"use client";

import { formatStaffItemValue } from "@hype/contracts/staff-item-registry";
import type {
	StaffItemChange,
	StaffItemChangeAction,
	StaffItemFacts,
} from "@hype/contracts/staff-items";
import { Button } from "@hype/ui/components/button";
import { Undo2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { Num } from "@/components/core/num";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";

const ACTION_LABEL: Record<StaffItemChangeAction, string> = {
	bulk: "Bulk edit",
	create: "Created",
	duplicate: "Copied from another item",
	edit: "Edited",
	restore: "Restored",
	retire: "Retired",
	revert: "Change undone",
};

const REVERTABLE: StaffItemChangeAction[] = ["edit", "bulk", "revert"];

function Fact({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="rounded-lg bg-tint p-3">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
		</div>
	);
}

/** Who holds the item, what is listed, and what gives it out. */
export function FactsPanel({ facts }: { facts: StaffItemFacts }) {
	return (
		<Panel aria-label="Facts">
			<PanelTitle
				hint="Check these before changing what the item does."
				title="Facts"
			/>
			<dl className="mt-4 grid grid-cols-2 gap-2">
				<Fact
					label="Copies in backpacks"
					value={`${formatNumber(facts.ownedCopies)} (${countLabel(facts.ownedPlayers, "player")})`}
				/>
				<Fact
					label="Copies held by games"
					value={<Num value={facts.heldCopies} />}
				/>
				<Fact label="Market listings" value={<Num value={facts.listed} />} />
				<Fact
					label="Lowest listing"
					value={
						facts.lowestListing === null
							? "None"
							: formatCredits(facts.lowestListing)
					}
				/>
				<Fact label="Sold from the shop" value={<Num value={facts.sold} />} />
			</dl>
			<h3 className="mt-5 font-medium text-sm">Used as a reward in</h3>
			{facts.rewards.length === 0 ? (
				<p className="mt-1 text-muted-foreground text-sm">
					Nothing gives this item out: no reward table names it and it is in no
					drop pool.
				</p>
			) : (
				<ul className="mt-2 space-y-1 text-sm">
					{facts.rewards.map((reward) => (
						<li
							className="flex items-baseline justify-between gap-3"
							key={`${reward.source}-${reward.label}-${reward.detail}`}
						>
							<span className="min-w-0">{reward.label}</span>
							{reward.detail ? (
								<span className="shrink-0 text-muted-foreground tabular-nums">
									{reward.detail}
								</span>
							) : null}
						</li>
					))}
				</ul>
			)}
		</Panel>
	);
}

/** The item's last changes, newest first, each with what changed and why. */
export function HistoryPanel({
	history,
	onRevert,
}: {
	history: StaffItemChange[];
	/** Owner role: undo one change (opens the confirmation). */
	onRevert?: (change: StaffItemChange) => void;
}) {
	return (
		<Panel aria-label="Last changes">
			<PanelTitle
				hint="Every change by staff, newest first."
				title="Last changes"
			/>
			{history.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No staff member has changed this item in the console yet.
				</p>
			) : (
				<ol className="mt-3 space-y-2">
					{history.map((change) => (
						<li className="rounded-lg bg-tint p-3 text-sm" key={change.id}>
							<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
								<div className="min-w-0">
									<p className="font-medium">
										{ACTION_LABEL[change.action]} by {change.actor.name}
									</p>
									<StaffTime
										className="text-muted-foreground text-xs"
										date={change.at}
									/>
								</div>
								{onRevert &&
								REVERTABLE.includes(change.action) &&
								change.changes.length > 0 ? (
									<Button
										onClick={() => onRevert(change)}
										size="xs"
										variant="secondary"
									>
										<Undo2Icon />
										Undo
									</Button>
								) : null}
							</div>
							{change.changes.length > 0 ? (
								<ul className="mt-2 space-y-0.5">
									{change.changes.map((entry) => (
										<li className="break-words" key={entry.field}>
											<span className="text-muted-foreground">
												{entry.label}:
											</span>{" "}
											{formatStaffItemValue(entry.field, entry.before)}
											<span className="text-muted-foreground"> to </span>
											{formatStaffItemValue(entry.field, entry.after)}
										</li>
									))}
								</ul>
							) : null}
							{change.reason ? (
								<p className="mt-2 break-words text-muted-foreground">
									Reason: {change.reason}
								</p>
							) : null}
							{change.ownedCopies > 0 ? (
								<p className="mt-1 text-muted-foreground text-xs tabular-nums">
									{countLabel(change.ownedCopies, "copy", "copies")} held by{" "}
									{countLabel(change.ownedPlayers, "player")} at the time
								</p>
							) : null}
							{change.submissionId ? (
								<p className="mt-1 text-muted-foreground text-xs">
									Made from a workshop submission.
								</p>
							) : null}
						</li>
					))}
				</ol>
			)}
		</Panel>
	);
}
