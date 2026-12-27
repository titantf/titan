"use client";

import Link from "next/link";
import { useMemo } from "react";

import { ContractWant } from "@/components/servers/interested/want-later";

import { LocalTime } from "./hub-clock";
import { ZoneHeading } from "./hub-states";
import { kindVars } from "./kind-meta";
import { describeRule } from "./law-words";
import { RewardRow } from "./reward-row";
import { Count, FillBar } from "./task-bar";
import type { HubGroup } from "./types";

const TEAMS = { blue: "BLU", red: "RED" } as const;
const FILLED_BY = {
	party: "Your party",
	server: "Everyone on the server",
	team: "Your team on the server",
} as const;

/** Whose progress the card shows: "RED on Titan 2Fort", or who can fill it. */
function whose({ place, scope, team }: HubGroup): string {
	if (!place) {
		return FILLED_BY[scope];
	}
	return team ? `${TEAMS[team]} on ${place}` : place;
}

/** The player's own part, and what it needs before the contract pays them. */
function OwnPart({ group }: { group: HubGroup }) {
	if (group.paid) {
		return (
			<p className="font-semibold text-sm text-success">
				Paid today. You can earn it again tomorrow.
			</p>
		);
	}
	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-3 text-sm">
				<span>Your part to get paid</span>
				<Count max={group.minPart} value={group.mine} />
			</div>
			<FillBar
				label="Your part to get paid"
				max={group.minPart}
				value={group.mine}
			/>
		</div>
	);
}

function GroupCard({
	group,
	nowMs,
	signedIn,
}: {
	group: HubGroup;
	nowMs: number;
	signedIn: boolean;
}) {
	const words = describeRule(group.rule, group.goal);
	const contract = useMemo(() => ({ mode: "all", tasks: [group] }), [group]);
	const noParty = signedIn && group.scope === "party" && !group.endsAt;
	return (
		<article
			aria-label={group.description}
			className="flex flex-col gap-3 rounded-2xl bg-card p-4"
			style={kindVars("quest")}
		>
			<div>
				<h3 className="text-balance font-display font-extrabold text-lg uppercase leading-[1.05]">
					{group.description}
				</h3>
				<p className="pt-1 text-muted-foreground text-xs">
					{whose(group)}
					{group.hard ? " · Hard" : ""}
				</p>
			</div>
			<div className="space-y-1.5">
				<div className="flex items-start justify-between gap-3">
					<p className="min-w-0 text-sm leading-5">{words.sentence}</p>
					<Count max={group.goal} value={group.progress} />
				</div>
				<FillBar
					label={words.sentence}
					max={group.goal}
					value={group.progress}
				/>
				{words.notes.length > 0 ? (
					<p className="text-muted-foreground text-xs">
						{words.notes.join(" · ")}
					</p>
				) : null}
			</div>
			{signedIn && !noParty ? <OwnPart group={group} /> : null}
			{noParty ? (
				<p className="text-sm">
					You are in no party.{" "}
					<Link
						className="font-semibold underline"
						href="/servers?want=contract#parties"
					>
						Find or open one
					</Link>
				</p>
			) : null}
			<ContractWant
				contract={contract}
				id={group.id}
				title={group.description}
			/>
			<RewardRow className="mt-auto pt-1" rewards={group.rewards} />
			{group.endsAt ? (
				<p className="text-muted-foreground text-xs">
					{"Starts again "}
					<LocalTime date={group.endsAt} nowMs={nowMs} />
				</p>
			) : null}
		</article>
	);
}

/** Group contracts (#196): what a server, a team or a party fills together. */
export function GroupContracts({
	groups = [],
	nowMs,
	signedIn = false,
}: {
	groups?: HubGroup[];
	nowMs: number;
	signedIn?: boolean;
}) {
	if (groups.length === 0) {
		return null;
	}
	return (
		<section aria-labelledby="zone-groups">
			<ZoneHeading
				id="zone-groups"
				note="Filled together. Everyone who adds enough is paid."
				title="Group contracts"
			/>
			<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
				{groups.map((group) => (
					<GroupCard
						group={group}
						key={group.id}
						nowMs={nowMs}
						signedIn={signedIn}
					/>
				))}
			</div>
		</section>
	);
}
