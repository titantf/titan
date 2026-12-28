// What a ranked run of a mission pays on top of the usual XP (#1980), before
// you play it. The numbers are the ones the server pays with.
import {
	countsForMapChest,
	type MissionTimeMission,
} from "@hype/contracts/mission-times";
import {
	ECONOMY_XP_BASE,
	MVM_RATING,
	MVM_RECORD_REWARDS,
	placeText,
} from "@hype/game-contract";
import type { Route } from "next";
import Link from "next/link";

import { docsUrl } from "@/components/core/docs-link";
import { formatNumberFull } from "@/lib/format";

import { MissionHeading } from "./mission-heading";
import { MissionStarRewards } from "./mission-star-rewards";

const { map, passed, pr, stars, waves, weekly, wr } = MVM_RECORD_REWARDS;

const xpText = (share: number) =>
	`${formatNumberFull(Math.round(ECONOMY_XP_BASE.missionCompleted * share))} XP`;

/** "2nd to 3rd". */
const placesText = (from: number, to: number) =>
	from === to ? placeText(from) : `${placeText(from)} to ${placeText(to)}`;

interface Offer {
	gives: string;
	what: string;
}

const RECORDS: Offer[] = [
	{ gives: `+${xpText(pr.xp)}`, what: "Beat your own best time (PR)" },
	{
		gives: `+${xpText(wr.xp)} and an ${wr.chest} Chest`,
		what: "Beat everyone's best time (WR)",
	},
	{
		gives: `+${xpText(passed.xp)} each, up to ${xpText(passed.most)}`,
		what: "Pass other players on the board",
	},
	{
		gives: `+${xpText(waves.pr)} or +${xpText(waves.wr)} each, up to ${xpText(waves.most)}`,
		what: "Best time of a wave, your own or everyone's",
	},
];

const WEEKLY: Offer[] = weekly.places.map(({ chest, to, xp }, index) => ({
	gives: `+${xpText(xp)} and ${chest === "Rare" ? "a" : "an"} ${chest} Chest`,
	what: `${placesText((weekly.places[index - 1]?.to ?? 0) + 1, to)} place of the week`,
}));

/** Chests for the first 2 to 5 stars. */
const CHESTS = ([2, 3, 4, 5] as const).map((count) => ({
	chest: stars[count],
	stars: count,
}));

function Offers({ label, offers }: { label: string; offers: Offer[] }) {
	return (
		<dl
			aria-label={label}
			className="divide-y divide-border/60 rounded-lg bg-card text-sm"
		>
			{offers.map(({ gives, what }) => (
				<div
					className="flex flex-col gap-x-6 px-4 py-2.5 sm:flex-row sm:justify-between"
					key={what}
				>
					<dt className="text-muted-foreground">{what}</dt>
					<dd className="font-semibold tabular-nums sm:text-right">{gives}</dd>
				</div>
			))}
		</dl>
	);
}

export function MissionRewards({
	mission,
	missions,
	starTimes,
}: {
	mission: MissionTimeMission;
	/** Every mission of the same map. */
	missions: readonly MissionTimeMission[];
	/** False while no difficulty of the mission has star times. */
	starTimes: boolean;
}) {
	if (mission.tooShort) {
		return (
			<section aria-labelledby="mission-rewards">
				<MissionHeading id="mission-rewards">Rewards</MissionHeading>
				<p className="text-muted-foreground text-sm">
					This mission is too short for rewards. It only pays a little XP.
				</p>
			</section>
		);
	}
	const onMap = missions.filter(countsForMapChest).length;
	return (
		<section aria-labelledby="mission-rewards">
			<MissionHeading id="mission-rewards">Rewards</MissionHeading>
			<p className="mb-3 max-w-prose text-muted-foreground text-sm">
				On top of the {xpText(1)} for the mission, for ranked runs in which you
				played at least half of the waves. Your boosts add to the XP.{" "}
				<Link
					className="underline underline-offset-2"
					href={docsUrl("getting-started/levels#mvm-record-rewards") as Route}
				>
					How rewards work
				</Link>
			</p>
			<div className="space-y-3">
				<MissionStarRewards chests={CHESTS} mission={mission} />
				{starTimes ? null : (
					<p className="max-w-prose text-sm">
						This mission has no star times yet, so its runs have no stars. They
						come at the latest after {MVM_RATING.clearsNeeded} finished runs
						with the same number of players. Earlier runs then get their stars
						too.
					</p>
				)}
				<p className="text-muted-foreground text-sm">
					Each star count pays once per mission.
					{countsForMapChest(mission) && onMap >= map.minMissions
						? ` 5 stars on ${onMap === 2 ? "both" : `all ${onMap}`} missions of this map give a ${map.chest} Chest.`
						: ""}
				</p>
				<div className="grid items-start gap-3 xl:grid-cols-2">
					<Offers label="Best times" offers={RECORDS} />
					<Offers label="Places of the week" offers={WEEKLY} />
				</div>
				<p className="max-w-prose text-muted-foreground text-sm">
					Best times pay in up to {MVM_RATING.paidPerDay} missions a day (UTC).
					Places of the week pay on boards with at least {weekly.minPlayers}{" "}
					players that week, for your best {weekly.most} boards.
				</p>
			</div>
		</section>
	);
}
