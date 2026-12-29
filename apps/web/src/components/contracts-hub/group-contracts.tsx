"use client";

import Link from "next/link";
import { useMemo } from "react";

import { ContractWant } from "@/components/servers/interested/want-later";
import { CountStepper } from "@/components/steps/stepper";

import { LocalTime } from "./hub-clock";
import { ZoneHeading } from "./hub-states";
import { kindVars } from "./kind-meta";
import { describeRule } from "./law-words";
import { RewardRow } from "./reward-row";
import { Count } from "./task-bar";
import type { HubGroup } from "./types";

const TEAMS = { blue: "BLU", red: "RED" } as const;
/** Who fills it, and the words of a part: the player's own, or on a profile. */
const YOURS = {
	filledBy: {
		party: "Your party",
		server: "Everyone on the server",
		team: "Your team on the server",
	},
	paid: "Paid today. You can earn it again tomorrow.",
	part: "Your part to get paid",
} as const;
const THEIRS = {
	filledBy: {
		party: "Their party",
		server: "Everyone on the server",
		team: "Their team on the server",
	},
	paid: "Paid today.",
	part: "Their part to get paid",
} as const;
type Words = typeof THEIRS | typeof YOURS;

/** Whose progress the card shows: "RED on Titan 2Fort", or who can fill it. */
function whose({ place, scope, team }: HubGroup, words: Words): string {
	if (!place) {
		return words.filledBy[scope];
	}
	return team ? `${TEAMS[team]} on ${place}` : place;
}

/** The player's own part, and what it needs before the contract pays them. */
function OwnPart({ group, words }: { group: HubGroup; words: Words }) {
	if (group.paid) {
		return <p className="font-semibold text-sm text-success">{words.paid}</p>;
	}
	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-3 text-sm">
				<span>{words.part}</span>
				<Count max={group.minPart} value={group.mine} />
			</div>
			<CountStepper label={words.part} max={group.minPart} value={group.mine} />
		</div>
	);
}

function GroupCard({
	group,
	nowMs,
	publicView,
	signedIn,
}: {
	group: HubGroup;
	nowMs: number;
	publicView: boolean;
	signedIn: boolean;
}) {
	const words = describeRule(group.rule, group.goal);
	const contract = useMemo(() => ({ mode: "all", tasks: [group] }), [group]);
	const noParty = signedIn && group.scope === "party" && !group.endsAt;
	const own = publicView ? THEIRS : YOURS;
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
					{whose(group, own)}
					{group.hard ? " · Hard" : ""}
				</p>
			</div>
			<div className="space-y-1.5">
				<div className="flex items-start justify-between gap-3">
					<p className="min-w-0 text-sm leading-5">{words.sentence}</p>
					<Count max={group.goal} value={group.progress} />
				</div>
				<CountStepper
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
			{publicView || (signedIn && !noParty) ? (
				<OwnPart group={group} words={own} />
			) : null}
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
			{publicView ? null : (
				<ContractWant
					contract={contract}
					id={group.id}
					title={group.description}
				/>
			)}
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
	publicView = false,
	signedIn = false,
}: {
	groups?: HubGroup[];
	nowMs: number;
	/** On a profile, for everyone: the part of the player it is about. */
	publicView?: boolean;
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
						publicView={publicView}
						signedIn={signedIn}
					/>
				))}
			</div>
		</section>
	);
}
