import { BALANCE_LISTS } from "@hype/contracts/balance/lists";
import type { InterestedState } from "@hype/contracts/interested";
import { missionDifficulty } from "@hype/contracts/mission-difficulty";
import type { MissionStars } from "@hype/contracts/mission-stars";
import {
	MISSION_TIME_GROUPS,
	type MissionTimeGroup,
	type MissionTimeMission,
	type MissionTimesBoard,
	missionTimeGroup,
	openingGroup,
	UNKNOWN_VERSION,
	versionKey,
} from "@hype/contracts/mission-times";
import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { ChallengeNowButton } from "@/components/servers/challenge-now/challenge-button";
import { WantBlock } from "@/components/servers/interested/want-later";
import { MapPicture } from "@/components/servers/map-picture";
import { mapHref, prettyMap } from "@/components/servers/rotation-model";
import { BackLink } from "@/components/site/back-link";
import { PageHeader } from "@/components/site/page-header";
import {
	RememberedList,
	RememberedReset,
} from "@/components/site/remembered-list";
import { countLabel, formatDayUtc } from "@/lib/format";

import { ScopeChip } from "./board-scope-bar";
import { MissionHeading } from "./mission-heading";
import { NoTimes } from "./mission-no-times";
import { missionMapHref } from "./mission-path";
import { MissionRewards } from "./mission-rewards";
import { missionRunsHref } from "./mission-runs";
import { LinkSelect, LinkSwitch } from "./mission-select";
import { MissionServers } from "./mission-servers";
import { MissionStarTable } from "./mission-star-times";
import { MissionStepper } from "./mission-steps";
import {
	type MissionChoice,
	missionTimesHref,
	teamLabel,
	versionLabel,
} from "./mission-times";
import {
	MissionOlderTable,
	MissionTimesTable,
	MissionWavesTable,
} from "./mission-times-table";
import { missionTitle } from "./mission-title";

const CHIPS =
	"page-bleed flex gap-1.5 overflow-x-auto py-1 max-sm:[scrollbar-width:none]";

/** What a group's runs are called after the mission's name. */
const GROUP_NOTES: Record<MissionTimeGroup["best"], string> = {
	bestSeconds: "",
	extendedBestSeconds: " with the extended upgrades",
	extendedX1000BestSeconds: " at x1000 with the extended upgrades",
	x1000BestSeconds: " at x1000",
};

/**
 * The versions of the weapon lists that have runs here (#1845), with the day
 * each came, and where to see what the shown one changed.
 */
function VersionSelect({
	board: { unknownVersions, version, versions },
	hrefOf,
}: {
	board: MissionTimesBoard;
	hrefOf: (version: string | null) => string;
}) {
	if (versions.length === 0 && version === null) {
		return null;
	}
	const shown = versions.find((choice) => versionKey(choice) === version);
	const options = [
		{ label: "All versions", value: hrefOf(null) },
		...versions.map((choice) => ({
			label: `${versionLabel(choice)}, since ${formatDayUtc(choice.startedAt)} (${countLabel(choice.runs, "run")})`,
			value: hrefOf(versionKey(choice)),
		})),
		...(unknownVersions > 0 || version === UNKNOWN_VERSION
			? [
					{
						label: `Version unknown (${countLabel(unknownVersions, "run")})`,
						value: hrefOf(UNKNOWN_VERSION),
					},
				]
			: []),
	];
	const value = hrefOf(version);
	return (
		<>
			<LinkSelect
				label="Version"
				options={
					options.some((option) => option.value === value)
						? options
						: [...options, { label: "A version without runs here", value }]
				}
				value={value}
			/>
			{shown ? (
				<Link
					className="flex min-h-9 items-center rounded-sm text-sm underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
					href={`/workshop/balance?list=${shown.list}` as Route}
				>
					What changed in the {BALANCE_LISTS[shown.list].label} list
				</Link>
			) : null}
		</>
	);
}

/** The address of a board with one of its choices changed; the others stay. */
function choiceHref(board: MissionTimesBoard) {
	const { mission, season, team, version } = board;
	const invalid = board.invalid !== undefined;
	const shown = missionTimeGroup(board.x1000, board.extended);
	const opening = openingGroup(mission);
	return (
		change: Pick<MissionChoice, "invalid" | "season" | "team" | "version">,
		group: MissionTimeGroup = shown
	) => {
		const choice = { invalid, season, team, version, ...change };
		return missionTimesHref(mission.id, {
			...choice,
			// A version belongs to its difficulty, also on the next mission.
			...(group === opening && !choice.version
				? {}
				: { extended: group.extended, x1000: group.x1000 }),
		});
	};
}

/**
 * Difficulty, team size, season and version. Every choice is an address, so
 * a board can be shared; the other choices stay. The difficulty the page
 * opens with is left out of it. Only difficulties with a time or star times
 * are offered, and all of them with "Show invalid runs".
 */
function Choices({
	board,
	stars,
}: {
	board: MissionTimesBoard;
	stars: MissionStars | null;
}) {
	const { mission, seasons, team, teams } = board;
	const invalid = board.invalid !== undefined;
	const shown = missionTimeGroup(board.x1000, board.extended);
	const href = choiceHref(board);
	const starred = stars?.groups.map((group) =>
		missionTimeGroup(group.x1000, group.extended)
	);
	const groups = MISSION_TIME_GROUPS.filter(
		(group) =>
			invalid || // a run that does not count can be on a difficulty without a time
			group.best === "bestSeconds" ||
			group === shown ||
			starred?.includes(group) ||
			typeof mission[group.best] === "number"
	);
	const sizes = [
		...new Set([
			...teams,
			...(stars?.teams.map(({ teamSize }) => teamSize) ?? []),
			...(team === null ? [] : [team]),
		]),
	].sort((a, b) => a - b);
	return (
		<div className="mb-6 space-y-2">
			<div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
				{seasons.length > 0 ? (
					<LinkSelect
						label="Season"
						options={[
							{ label: "All time", value: href({ season: null }) },
							...seasons.map(({ name, number }) => ({
								label: name || `Season ${number}`,
								value: href({ season: number }),
							})),
						]}
						value={href({})}
					/>
				) : null}
				<VersionSelect
					board={board}
					hrefOf={(picked) => href({ version: picked })}
				/>
				<div className="flex items-center gap-2">
					<LinkSwitch
						checked={invalid}
						href={href({ invalid: !invalid })}
						label="Show invalid runs"
					/>
					<RememberedReset />
				</div>
			</div>
			{groups.length > 1 ? (
				<nav aria-label="Difficulty" className={CHIPS}>
					{groups.map((group) => (
						<ScopeChip
							active={group === shown}
							href={href({ team: null, version: null }, group)}
							key={group.best}
						>
							{group.label}
						</ScopeChip>
					))}
				</nav>
			) : null}
			{sizes.length > 0 ? (
				<nav aria-label="Team size" className={CHIPS}>
					<ScopeChip active={team === null} href={href({ team: null })}>
						Any team size
					</ScopeChip>
					{sizes.map((size) => (
						<ScopeChip
							active={size === team}
							href={href({ team: size })}
							key={size}
						>
							{teamLabel(size)}
						</ScopeChip>
					))}
				</nav>
			) : null}
		</div>
	);
}

/** The records of one mission: the fastest teams, then the best of each wave. */
export function MissionBoard({
	board,
	cover,
	stars,
	timed,
	want,
}: {
	board: MissionTimesBoard;
	/** The map's picture; without it the browser looks it up. */
	cover?: string;
	/** The star times at the shown difficulty; `null` when they are not read. */
	stars: MissionStars | null;
	/** Every mission with a time, to step to. */
	timed: MissionTimeMission[];
	/** Who wants to play it; without it the browser asks. */
	want?: InterestedState;
}) {
	const { extended, invalid, items, mission, older, season, team } = board;
	const { version, waves, x1000 } = board;
	const group = missionTimeGroup(x1000, extended);
	const href = choiceHref(board);
	const choice = `${mission.id}:${group.best}:${team}:${season}:${version}`;
	const map = prettyMap(mission.map);
	const name = `${mission.name}${GROUP_NOTES[group.best]}`;
	const facts = [
		missionDifficulty(mission),
		mission.waves === null ? null : countLabel(mission.waves, "wave"),
	].filter(Boolean);
	const narrowed = season !== null || team !== null || version !== null;
	return (
		<>
			<BackLink href={missionMapHref(mission.map)}>{map} missions</BackLink>
			<MissionStepper
				mission={mission}
				missions={board.missions}
				timed={timed}
			/>
			<div className="flex flex-col gap-x-5 sm:flex-row">
				<MapPicture
					className="mb-4 aspect-[16/10] w-full rounded-xl sm:w-56"
					cover={cover}
					first
					map={mission.map}
				/>
				<PageHeader
					actions={
						<>
							<ChallengeNowButton
								map={mission.map}
								mission={mission.id}
								title={mission.name}
							/>
							<Link
								className={buttonVariants({ variant: "outline" })}
								href={missionRunsHref({ map: mission.map })}
							>
								All runs on this map
							</Link>
						</>
					}
					className="sm:items-start"
					description={
						<>
							On{" "}
							<Link
								className="font-medium text-foreground underline underline-offset-2"
								href={mapHref(mission.map)}
							>
								{map}
							</Link>
							{facts.length > 0 ? `, ${facts.join(", ")}` : ""}. The time is the
							won waves added up; breaks and lost tries do not count.
						</>
					}
					title={missionTitle(mission.name)}
				/>
			</div>
			<WantBlock
				className="mb-4"
				initial={want}
				target={{ kind: "mission", map: mission.map, mission: mission.id }}
			/>
			<RememberedList
				choices="season team x1000 extended version invalid"
				key={mission.id}
				name="board-missions"
			>
				<Choices board={board} stars={stars} />
				<div className="space-y-8">
					{stars ? (
						<MissionStarTable
							name={name}
							stars={stars}
							team={team}
							teamHref={(size) => href({ team: size })}
						/>
					) : null}
					<section aria-labelledby="mission-teams">
						<MissionHeading id="mission-teams">Fastest teams</MissionHeading>
						<MissionTimesTable
							caption={`Fastest teams on ${name}`}
							empty={
								<NoTimes invalid={invalid !== undefined} mission={mission}>
									{narrowed
										? "No ranked time with these choices yet."
										: `Nobody has a ranked time on ${name} yet.`}
								</NoTimes>
							}
							invalid={invalid}
							key={choice}
							rows={items}
							x1000={x1000}
						/>
					</section>
					<MissionRewards
						mission={mission}
						missions={board.missions}
						starTimes={stars === null || stars.groups.length > 0}
					/>
					{waves.length > 0 ? (
						<section aria-labelledby="mission-waves">
							<MissionHeading id="mission-waves">
								Best time per wave
							</MissionHeading>
							<MissionWavesTable
								caption={`Best time of each wave of ${name}`}
								key={choice}
								rows={waves}
							/>
						</section>
					) : null}
					{older.length > 0 ? (
						<section aria-labelledby="mission-older">
							<MissionHeading id="mission-older">Older runs</MissionHeading>
							<p className="mb-3 text-muted-foreground text-sm">
								From before the ranked rules, so without a rank. The time is the
								whole run, breaks and lost tries included.
							</p>
							<MissionOlderTable
								caption={`Older runs of ${name}`}
								key={choice}
								rows={older}
							/>
						</section>
					) : null}
					<MissionServers map={mission.map} />
				</div>
			</RememberedList>
		</>
	);
}
