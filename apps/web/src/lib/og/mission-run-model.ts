/**
 * The share card of one finished MvM run (#1893): its map's picture, the
 * mission, the time and the team, and in words what the page of the run says
 * too: x1000 or the extended upgrades, its modifiers, and why it has no rank.
 * The page's description says the same. Pure; load-mission-run.ts reads the data.
 */
import type { MissionRunDetail } from "@hype/contracts/mission-runs";

import { prettyMap } from "@/components/servers/rotation-model";
import { missionWithMap } from "@/components/stats/mission-name";
import {
	modeLabel,
	timeLabel,
	unrankedText,
} from "@/components/stats/mission-runs";
import {
	missionTime,
	modsText,
	teamLabel,
} from "@/components/stats/mission-times";

import type { DetailCardModel } from "./detail-card";
import { countOf, formatCount } from "./text";

/** How it was played and why it has no rank: "x1000", "Chaos". */
const playedAs = (run: MissionRunDetail): string[] =>
	[
		run.mode === "normal" ? null : modeLabel(run.mode),
		modsText(run),
		unrankedText(run),
	].filter((part) => part !== null);

/** The words under a link to the run, and in a search. */
export function missionRunDescription(run: MissionRunDetail): string {
	const { exact, mission, seconds, teamSize, waves } = run;
	const facts = [
		seconds === null
			? null
			: `${timeLabel(run).toLowerCase()} ${missionTime(seconds, exact)}`,
		teamSize === 1 ? "solo" : teamLabel(teamSize),
		waves ? countOf(waves, "wave") : null,
	].filter(Boolean);
	return `${[
		`A finished run of ${missionWithMap(mission)} on Titan: ${facts.join(", ")}`,
		...playedAs(run),
		"See each wave and what every player did",
	].join(". ")}.`;
}

export function missionRunCard(
	run: MissionRunDetail,
	picture: string
): DetailCardModel {
	const { exact, mission, seconds, teamSize, waves } = run;
	const map = prettyMap(mission.map);
	return {
		alt: `A finished run of ${mission.name}, a Mann vs. Machine mission on ${map}, on Titan.`,
		art: { kind: "cover", src: picture },
		facts: [
			...(seconds === null
				? []
				: [{ label: timeLabel(run), value: missionTime(seconds, exact) }]),
			{ label: "Team", value: teamLabel(teamSize) },
			...(waves
				? [
						{
							label: waves === 1 ? "Wave" : "Waves",
							value: formatCount(waves),
						},
					]
				: []),
		],
		kind: "MvM run",
		text: [map, ...playedAs(run)].join(". "),
		title: mission.name,
	};
}
