// Mann vs. Machine panels over the wave bar, laid out from their own .res
// files: the ready panel between waves (hudtournament.res, its if_mvm keys
// and playerpanels_kv) and the tank's health bar (tankstatuspanel.res with
// tankprogressbar.res inside). The players and the tank's health are a
// sample moment.

import type { TfClass } from "@hype/tf-stage";

import { units } from "@/lib/tf2/hud/paint";
import { classFile } from "@/lib/tf2/hud/pictures";
import { PLAYERS } from "@/lib/tf2/hud/samples";

import type { ArtProps, ArtTable } from "./context";
import { at } from "./kit";
import { Picture } from "./pictures";
import { Caption } from "./round-art";

/** clientscheme.res PlayerPanelPlayerName and HudFontSmallishBold. */
const PLAYER_NAME = { family: "Verdana", tall: 6, weight: 500 } as const;
const SMALLISH_BOLD = { family: "TF2 Build", tall: 16, weight: 500 } as const;

/** playerpanels_kv color_ready and color_notready: a panel's background. */
const READY = "rgb(0 255 0 / 0.86)";
const NOT_READY = "rgb(0 0 0 / 0.86)";

/** An MvM player panel: 55 by 35, the next 52 along (team2_player_delta_x). */
const PLAYER_WIDE = 55;
const PLAYER_STEP = 52;
const PLAYER_TOP = 66;

/** Your five teammates; you come first, not ready yet. */
const TEAMMATES: readonly { cls: TfClass; name: string; ready: boolean }[] = [
	{ cls: "heavy", name: PLAYERS[9], ready: true },
	{ cls: "medic", name: PLAYERS[2], ready: true },
	{ cls: "engineer", name: PLAYERS[3], ready: false },
	{ cls: "scout", name: PLAYERS[10], ready: true },
	{ cls: "demoman", name: PLAYERS[4], ready: false },
];

/** One defender's panel: RED class icon on black, the ready box and the name. */
function PlayerPanel({
	cls,
	ctx,
	left,
	name,
	ready,
}: Pick<ArtProps, "ctx"> & {
	cls: TfClass;
	left: number;
	name: string;
	ready: boolean;
}) {
	return (
		<span
			style={{
				...at(left, PLAYER_TOP, PLAYER_WIDE, 35),
				background: ready ? READY : NOT_READY,
			}}
		>
			<i style={{ ...at(5, 4, 20, 20), background: "#000" }} />
			<span style={at(5, 4, 20, 20)}>
				<Picture name={`class/${classFile(cls, "red")}`} />
			</span>
			<span style={at(30, 6, 16, 16)}>
				<Picture
					name="tournament-panel-brown"
					style={{ borderWidth: units(3) }}
				/>
			</span>
			{ready ? (
				<span style={at(32, 8, 12, 12)}>
					<Picture name="checkmark" />
				</span>
			) : null}
			<Caption
				align="center"
				box={at(4, 25, 48, 8)}
				ctx={ctx}
				face={PLAYER_NAME}
			>
				{name}
			</Caption>
		</span>
	);
}

/**
 * HudTournament in MvM (c-250, 500 wide): a panel per defender in a row at
 * y 66, which the game centres in code, and "F4 = Toggle Ready"
 * (Tournament_Instructions_Ready) with its black copy one unit down and right.
 */
function Ready({ ctx, panel }: ArtProps) {
	const players = [
		{ cls: ctx.state.cls, name: PLAYERS[6], ready: false },
		...TEAMMATES,
	];
	const row = (players.length - 1) * PLAYER_STEP + PLAYER_WIDE;
	const first = (panel.frame.wide - row) / 2;
	return (
		<span className="hb-fill">
			{players.map((player, index) => (
				<PlayerPanel
					cls={player.cls}
					ctx={ctx}
					key={player.name}
					left={first + index * PLAYER_STEP}
					name={player.name}
					ready={player.ready}
				/>
			))}
			<Caption
				align="center"
				box={at(156, 106, 190, 20)}
				colour="#000"
				ctx={ctx}
				face={SMALLISH_BOLD}
			>
				F4 = Toggle Ready
			</Caption>
			<Caption
				align="center"
				box={at(155, 105, 190, 20)}
				ctx={ctx}
				face={SMALLISH_BOLD}
			>
				F4 = Toggle Ready
			</Caption>
		</span>
	);
}

/** How much health the sample tank has left. */
const TANK_HEALTH = 0.7;

/**
 * The tank's bar at the top of BossStatusPanel: the 200 by 24 brown panel,
 * and centred in it the 190 by 18 progress bar: the tank icon, the tan
 * frame and the blue bar inside it, 153 wide at full health.
 */
function TankBar() {
	return (
		<span className="hb-fill">
			<span style={at(0, 0, 200, 24)}>
				<Picture name="tournament-panel-brown" />
			</span>
			<span style={at(5, 3, 190, 18)}>
				<span style={at(5, 0, 18, 18)}>
					<Picture name="leaderboard/tank" />
				</span>
				<span style={at(29, 3, 155, 12)}>
					<Picture
						name="tournament-panel-tan"
						style={{ borderWidth: units(3) }}
					/>
				</span>
				<span style={at(30, 4, 153 * TANK_HEALTH, 10)}>
					<Picture
						name="tournament-panel-blu"
						style={{ borderWidth: units(3) }}
					/>
				</span>
			</span>
		</span>
	);
}

export const MVM_STATUS_ART: ArtTable = {
	"mvm:boss": TankBar,
	"mvm:ready": Ready,
};
