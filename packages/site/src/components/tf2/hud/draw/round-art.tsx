// Panels around a round that TF2 lays out inside one box, drawn at the
// places their own .res files give: the win panel's team scores
// (winpanel.res TeamScoresPanel), the freeze cam's killer background and
// screenshot notice (freezepanel_basic.res), Mann vs. Machine's wave status
// (wavestatuspanel.res) and your stats under the scoreboard (scoreboard.res
// LocalPlayerStatsPanel). Text is TF2's own, from tf_english.txt.

import type { SchemeFontDefaults } from "@hype/tf-hud/server";
import type { TfClass } from "@hype/tf-stage";
import type { CSSProperties, ReactNode } from "react";

import type { ArtProps, ArtTable } from "./context";
import { at, FaceWords } from "./kit";
import { Picture } from "./pictures";

const TAN_LIGHT = "rgb(235 226 202)";

/** ScoreboardTeamName, ScoreboardTeamScore, HudFontSmallestBold, SpectatorKeyHints, ScoreboardVerySmall. */
const TEAM_NAME = { family: "TF2 Secondary", tall: 20, weight: 500 } as const;
const TEAM_SCORE = { family: "TF2", tall: 52, weight: 400 } as const;
const SMALLEST_BOLD = { family: "TF2 Build", tall: 11, weight: 500 } as const;
const KEY_HINTS = { family: "Verdana", tall: 8, weight: 400 } as const;
const VERY_SMALL = { family: "Verdana", tall: 8, weight: 400 } as const;

/** A label in a box of its own, aligned as its textAlignment says. */
export function Caption({
	align = "flex-start",
	box,
	children,
	colour = TAN_LIGHT,
	ctx,
	face,
	shadow,
}: Pick<ArtProps, "ctx"> & {
	align?: CSSProperties["justifyContent"];
	box: CSSProperties;
	children: ReactNode;
	colour?: string;
	face: SchemeFontDefaults;
	shadow?: boolean;
}) {
	return (
		<span className="hb-label" style={{ ...box, justifyContent: align }}>
			<FaceWords
				colour={colour}
				ctx={ctx}
				face={face}
				style={shadow ? { textShadow: "1px 1px 0 #000" } : undefined}
			>
				{children}
			</FaceWords>
		</span>
	);
}

/** The win panel's two team boxes, each with its name and its score. */
function TeamScores({ ctx }: ArtProps) {
	return (
		<span className="hb-fill">
			<span style={at(50, 15, 135, 40)}>
				<Picture name="color-panel-blu-more-opaque" />
			</span>
			<span style={at(197, 15, 135, 40)}>
				<Picture name="color-panel-red-more-opaque" />
			</span>
			<Caption box={at(56, 25, 100, 20)} ctx={ctx} face={TEAM_NAME}>
				BLU
			</Caption>
			<Caption
				align="flex-end"
				box={at(224, 25, 100, 20)}
				ctx={ctx}
				face={TEAM_NAME}
			>
				RED
			</Caption>
			<Caption
				align="flex-end"
				box={at(80, 0, 100, 50)}
				ctx={ctx}
				face={TEAM_SCORE}
				shadow
			>
				2
			</Caption>
			<Caption box={at(202, 0, 100, 50)} ctx={ctx} face={TEAM_SCORE} shadow>
				1
			</Caption>
		</span>
	);
}

/** ScreenshotPanel: the camera and "[F5] Save this moment!" (TF_freezecam_snapshot). */
function Screenshot({ ctx }: ArtProps) {
	return (
		<span className="hb-fill">
			<span style={at(0, 8, 166, 38)}>
				<Picture name="freezecam-black-bg" />
			</span>
			<span style={at(3, 0, 36, 36)}>
				<Picture name="camera" />
			</span>
			<Caption box={at(40, 25, 133, 12)} ctx={ctx} face={KEY_HINTS}>
				[F5] Save this moment!
			</Caption>
		</span>
	);
}

/** The robots left in the wave, as the panel lists them under its bar. */
const ROBOTS: readonly (readonly [TfClass | "tank", number])[] = [
	["heavy", 18],
	["scout", 6],
	["soldier", 2],
	["tank", 1],
];

/** The light tile the game puts behind each robot: the icons are dark. */
const TILE: CSSProperties = {
	background: TAN_LIGHT,
	borderRadius: "calc(var(--u) * 2.5)",
};

/**
 * The wave status: the brown panel, "WAVE 1 / 6" (TF_PVE_WaveCount), the
 * progress bar in its tan frame, and the robots to come under it, which the
 * game adds in code. The game grows the brown panel down over the robots
 * and centres it on the bar and the title (both centred on x 300), so it
 * does not stay at the file's xpos 150.
 */
function Wave({ ctx }: ArtProps) {
	const first = 300 - (ROBOTS.length * 25) / 2;
	return (
		<span className="hb-fill">
			<span style={at(200, 2, 200, 60)}>
				<Picture name="tournament-panel-brown" />
			</span>
			<Caption
				align="center"
				box={at(200, 6, 200, 15)}
				ctx={ctx}
				face={SMALLEST_BOLD}
			>
				WAVE 1 / 6
			</Caption>
			<span style={at(210, 19, 180, 12)}>
				<Picture name="tournament-panel-tan" />
			</span>
			<span style={at(211, 20, 178 * 0.4, 10)}>
				<Picture name="tournament-panel-blu" />
			</span>
			{ROBOTS.map(([robot, count], index) => (
				<span key={robot}>
					<span
						style={{
							...at(first + index * 25 + 4.5, 33, 16, 16),
							...TILE,
						}}
					>
						<span style={at(1, 1, 14, 14)}>
							<Picture name={`leaderboard/${robot}`} />
						</span>
					</span>
					<Caption
						align="center"
						box={at(first + index * 25, 49, 25, 10)}
						ctx={ctx}
						face={SMALLEST_BOLD}
					>
						{count}
					</Caption>
				</span>
			))}
		</span>
	);
}

/** The local player's numbers: four columns of four (label east, number west). */
const STATS: readonly (readonly [string, string])[][] = [
	[
		["Kills:", "12"],
		["Deaths:", "4"],
		["Assists:", "6"],
		["Destruction:", "1"],
	],
	[
		["Captures:", "2"],
		["Defenses:", "1"],
		["Domination:", "1"],
		["Revenge:", "0"],
	],
	[
		["Invulns:", "0"],
		["Headshots:", "0"],
		["Teleports:", "0"],
		["Healing:", "0"],
	],
	[
		["Backstabs:", "0"],
		["Bonus:", "0"],
		["Support:", "3"],
		["Damage:", "1840"],
	],
];

/** Where each column's labels start, and its numbers (scoreboard.res). */
const COLUMNS = [
	[80, 180],
	[200, 305],
	[326, 425],
	[445, 545],
] as const;

function Stats({ ctx }: ArtProps) {
	return (
		<span className="hb-fill">
			{STATS.map((column, col) =>
				column.map(([label, value], row) => (
					<span key={label}>
						<Caption
							align="flex-end"
							box={at(COLUMNS[col][0], row * 10, 95, 20)}
							ctx={ctx}
							face={VERY_SMALL}
						>
							{label}
						</Caption>
						<Caption
							box={at(COLUMNS[col][1], row * 10, 35, 20)}
							ctx={ctx}
							face={VERY_SMALL}
						>
							{value}
						</Caption>
					</span>
				))
			)}
		</span>
	);
}

export const ROUND_ART: ArtTable = {
	"freezecam:killer.bg": () => <Picture name="color-panel-red" />,
	"freezecam:screenshot": Screenshot,
	"mvm:wave": Wave,
	"scores:scoreboard.stats": Stats,
	"winpanel:winPanel.scores": TeamScores,
};
