// The scoreboard (scoreboard.res): its frame, column widths, team headers,
// player lists and the local player's stats.

import { element, part, setting, ui } from "./define";
import type { ScreenDef } from "./types";

const FILE = ui("scoreboard");
const LISTS = [
	{ file: FILE, panel: ["BluePlayerList"] },
	{ file: FILE, panel: ["RedPlayerList"] },
];

function column(id: string, name: string, key: string) {
	return setting(id, name, key, "int", { max: 300, min: 0 });
}

export const SCORES_SCREEN: ScreenDef = {
	elements: [
		element("scoreboard", "scoreboard", "Scoreboard", FILE, "scores", {
			parts: [
				part("blueScore", "BLU score", "BlueTeamScore", "text", {
					number: true,
					shadow: "BlueTeamScoreDropshadow",
				}),
				part("redScore", "RED score", "RedTeamScore", "text", {
					number: true,
					shadow: "RedTeamScoreDropshadow",
				}),
				part("blueName", "BLU name", "BlueTeamLabel", "text"),
				part("redName", "RED name", "RedTeamLabel", "text"),
				part("blueCount", "BLU player count", "BlueTeamPlayerCount", "text"),
				part("redCount", "RED player count", "RedTeamPlayerCount", "text"),
				part("blueImage", "BLU team image", "BlueTeamImage", "image", {
					decor: true,
				}),
				part("redImage", "RED team image", "RedTeamImage", "image", {
					decor: true,
				}),
				part("blueLeader", "BLU leader avatar", "BlueLeaderAvatar", "image", {
					personal: true,
				}),
				part("redLeader", "RED leader avatar", "RedLeaderAvatar", "image", {
					personal: true,
				}),
				part("blueBg", "BLU header background", "BlueScoreBG", "image", {
					decor: true,
				}),
				part("redBg", "RED header background", "RedScoreBG", "image", {
					decor: true,
				}),
				part("bluePlayers", "BLU players", "BluePlayerList", "text"),
				part("redPlayers", "RED players", "RedPlayerList", "text"),
				part("background", "Background", "MainBG", "image", { decor: true }),
				part("divider", "Divider", "VerticalLine", "image", { decor: true }),
				part("server", "Server name", "ServerLabelNew", "text", {
					personal: true,
				}),
				part("map", "Map name", "MapName", "text"),
				part("timeLeft", "Time left", "ServerTimeLeftValue", "text"),
				part("timeLeftLabel", "Time left label", "ServerTimeLeftLabel", "text"),
				part("spectators", "Spectators", "Spectators", "text"),
				part("queue", "Spectators in queue", "SpectatorsInQueue", "text"),
				part("playerName", "Your name", "PlayerNameLabel", "text", {
					personal: true,
				}),
				part("playerScore", "Your score", "PlayerScoreLabel", "text"),
				part("classImage", "Your class image", "ClassImage", "image"),
				part("classModel", "Your class model", "classmodelpanel", "none"),
				part("stats", "Your stats", "LocalPlayerStatsPanel", "none"),
				part("duelStats", "Duel stats", "LocalPlayerDuelStatsPanel", "none"),
				part("footer", "Footer bar", "ShadedBar", "image", { decor: true }),
				part("mvm", "MvM scoreboard", "MvMScoreboard", "none"),
			],
			settings: [
				column("medalWidth", "Medal column", "medal_width"),
				column("avatarWidth", "Avatar column", "avatar_width"),
				column("spacer", "Column gap", "spacer"),
				column("nameWidth", "Name column", "name_width"),
				column("nemesisWidth", "Nemesis column", "nemesis_width"),
				column("classWidth", "Class column", "class_width"),
				column("scoreWidth", "Score column", "score_width"),
				column("pingWidth", "Ping column", "ping_width"),
				column("killstreakWidth", "Killstreak column", "killstreak_width"),
				setting("lineSpacing", "Row height", "linespacing", "int", {
					max: 40,
					min: 8,
					targets: LISTS,
				}),
			],
		}),
	],
	id: "scores",
	name: "Scoreboard",
	set: "badlands",
};
