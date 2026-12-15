// The panels of the screens around a match that TF2 draws in code: the
// scoreboard's player rows, the class and team buttons, the main menu's
// icon buttons and side panels, the freeze cam, the win panel and Mann vs.
// Machine. Each draws inside its panel's box.

import type { TfClass } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";

import { panelColour, panelFont, units } from "@/lib/tf2/hud/paint";
import { PLAYERS } from "@/lib/tf2/hud/samples";
import { settingNumber } from "@/lib/tf2/hud/setting-values";

import type { ArtProps, ArtTable } from "./context";
import { ClassModel, TargetName } from "./game-art";
import { Icon, type IconName } from "./icons";
import { Bar, Coin, FACES, FaceWords, HealthCross, Plate, Words } from "./kit";

/** A panel with a heading and a few lines under it. */
function Sheet({
	ctx,
	lines,
	title,
}: Pick<ArtProps, "ctx"> & { lines: readonly string[]; title: string }) {
	return (
		<Plate className="hb-fill hb-pad hb-stack">
			<FaceWords ctx={ctx} face={FACES.name}>
				{title}
			</FaceWords>
			{lines.map((line) => (
				<FaceWords ctx={ctx} face={FACES.label} key={line}>
					{line}
				</FaceWords>
			))}
		</Plate>
	);
}

const sheet =
	(title: string, lines: readonly string[] = []) =>
	({ ctx }: ArtProps) => <Sheet ctx={ctx} lines={lines} title={title} />;

const ROW_CLASSES: readonly TfClass[] = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
];

/** One team's players on the scoreboard, in the column widths the scoreboard sets. */
function Players({ ctx, element, panel }: ArtProps) {
	const blue = panel.def.id === "bluePlayers";
	const columns = {
		cls: settingNumber(element, "classWidth", 15),
		name: settingNumber(element, "nameWidth", 110),
		ping: settingNumber(element, "pingWidth", 23),
		score: settingNumber(element, "scoreWidth", 23),
	};
	const tall = Math.max(8, settingNumber(element, "lineSpacing", 16));
	const rows = Math.min(12, Math.floor(panel.frame.tall / tall));
	const font = panelFont(panel, ctx.layout);
	const colour = panelColour(panel, ctx.layout, ctx.state);
	return (
		<span className="hb-fill hb-table">
			{Array.from({ length: rows }, (_, index) => {
				const cls = ROW_CLASSES[(index + (blue ? 0 : 4)) % ROW_CLASSES.length];
				const name = PLAYERS[(index + (blue ? 0 : 6)) % PLAYERS.length];
				return (
					<span
						className={cn("hb-table__row", index === 0 && blue && "is-you")}
						key={name}
						style={{ height: units(tall) }}
					>
						<span style={{ width: units(columns.name) }}>
							{font ? (
								<Words colour={colour} font={font}>
									{name}
								</Words>
							) : (
								<FaceWords ctx={ctx} face={FACES.label}>
									{name}
								</FaceWords>
							)}
						</span>
						<span style={{ width: units(columns.cls) }}>
							<Coin cls={cls} />
						</span>
						<FaceWords
							ctx={ctx}
							face={FACES.label}
							style={{ width: units(columns.score) }}
						>
							{24 - index * 2}
						</FaceWords>
						<FaceWords
							ctx={ctx}
							face={FACES.label}
							style={{ width: units(columns.ping) }}
						>
							{40 + index * 7}
						</FaceWords>
					</span>
				);
			})}
		</span>
	);
}

const CLASS_OF_BUTTON: Readonly<Record<string, TfClass | "random">> = {
	demoman: "demoman",
	engineer: "engineer",
	heavyweapons: "heavy",
	medic: "medic",
	pyro: "pyro",
	random: "random",
	scout: "scout",
	sniper: "sniper",
	soldier: "soldier",
	spy: "spy",
};

/** A class on the class select row: its emblem, picked in TF2 by its picture. */
function ClassButton({ element }: ArtProps) {
	return (
		<span className="hb-centre hb-classbtn hb-fill">
			<Coin cls={CLASS_OF_BUTTON[element.def.id] ?? "random"} />
		</span>
	);
}

const DOORS: Readonly<
	Record<string, { name: string; tone: "blu" | "red" | "tan" | "dark" }>
> = {
	auto: { name: "Random", tone: "tan" },
	blue: { name: "BLU", tone: "blu" },
	red: { name: "RED", tone: "red" },
};

/** A team door, labelled in the button's own font. */
function Door({ ctx, element, panel }: ArtProps) {
	const door = DOORS[element.def.id] ?? {
		name: element.def.name,
		tone: "dark",
	};
	const font = panelFont(panel, ctx.layout);
	return (
		<Plate className="hb-door hb-fill" tone={door.tone}>
			{font ? (
				<Words font={font}>{door.name}</Words>
			) : (
				<FaceWords ctx={ctx} face={FACES.name}>
					{door.name}
				</FaceWords>
			)}
		</Plate>
	);
}

/** A small square menu button with its icon. */
const iconButton =
	(name: IconName) =>
	({ ctx, panel }: ArtProps) => (
		<Plate className="hb-centre hb-fill hb-iconbtn">
			<span style={{ color: panelColour(panel, ctx.layout, ctx.state) }}>
				<Icon name={name} />
			</span>
		</Plate>
	);

/** An item as the freeze cam and spectator show the killer's weapon. */
function Item({ ctx }: ArtProps) {
	return (
		<Plate className="hb-fill hb-pad hb-row">
			<Icon name="gun" />
			<span className="hb-stack">
				<FaceWords ctx={ctx} face={FACES.name}>
					Rocket Launcher
				</FaceWords>
				<FaceWords colour="#cf6a32" ctx={ctx} face={FACES.label}>
					Strange
				</FaceWords>
			</span>
		</Plate>
	);
}

/** The two team scores at the top of the win panel. */
function TeamScores({ ctx }: ArtProps) {
	return (
		<span className="hb-fill hb-row hb-scores">
			<Plate className="hb-centre" tone="blu">
				<FaceWords ctx={ctx} face={FACES.number}>
					2
				</FaceWords>
			</Plate>
			<Plate className="hb-centre" tone="red">
				<FaceWords ctx={ctx} face={FACES.number}>
					1
				</FaceWords>
			</Plate>
		</span>
	);
}

/** A badge next to a top player: a medal. */
function Badge() {
	return (
		<span className="hb-centre hb-fill hb-gold">
			<Icon name="medal" />
		</span>
	);
}

/** Mann vs. Machine's wave bar: the wave, how far in, the robots left. */
function Wave({ ctx }: ArtProps) {
	return (
		<Plate className="hb-fill hb-pad hb-stack">
			<FaceWords ctx={ctx} face={FACES.name}>
				Wave 3 / 7
			</FaceWords>
			<Bar colour="#8fb1d6" fill={0.4} />
			<span className="hb-row">
				{[18, 6, 2, 1].map((count, index) => (
					<span className="hb-row" key={count}>
						<Icon name={index === 3 ? "skull" : "robot"} />
						<FaceWords ctx={ctx} face={FACES.label}>
							{count}
						</FaceWords>
					</span>
				))}
			</span>
		</Plate>
	);
}

/** Credits dropped on the ground. */
function Dropped({ ctx }: ArtProps) {
	return (
		<span className="hb-centre hb-fill">
			<FaceWords colour="#8ee07a" ctx={ctx} face={FACES.smallNumber}>
				$25
			</FaceWords>
		</span>
	);
}

/** The tank warning that sweeps down from the top. */
function Warning() {
	return <i className="hb-fill hb-swoop" />;
}

/** The main menu's top bar. */
function TopBar() {
	return <Plate className="hb-bar-top hb-fill" tone="deep" />;
}

/** The character art beside the main menu. */
function Character() {
	return (
		<span className="hb-centre hb-fill hb-model">
			<Coin cls="heavy" />
		</span>
	);
}

const STATS = ["Kills 12", "Deaths 4", "Assists 6"];

/** Your own numbers under the scoreboard, side by side in its low strip. */
function Stats({ ctx }: ArtProps) {
	return (
		<Plate className="hb-fill hb-pad hb-stack">
			<FaceWords ctx={ctx} face={FACES.name}>
				Your stats
			</FaceWords>
			<span className="hb-row hb-stats">
				{STATS.map((stat) => (
					<FaceWords ctx={ctx} face={FACES.label} key={stat}>
						{stat}
					</FaceWords>
				))}
			</span>
		</Plate>
	);
}

/** The television you spectate from; its label is a panel of its own on the screen. */
function Television() {
	return <Plate className="hb-fill hb-tv" tone="deep" />;
}

/** The Freeze cam's nemesis notice. */
function Nemesis({ ctx }: ArtProps) {
	return (
		<Plate className="hb-centre hb-fill" tone="red">
			<FaceWords ctx={ctx} face={FACES.label}>
				Nemesis!
			</FaceWords>
		</Plate>
	);
}

export const SCREEN_ART: ArtTable = {
	"freezecam:killer.health": ({ ctx }) => (
		<span className="hb-centre hb-fill">
			<HealthCross ctx={ctx} value={92} />
		</span>
	),
	"freezecam:killer.name": TargetName,
	"freezecam:killer.nemesis": Nemesis,
	"freezecam:screenshot": sheet("F5", ["Save a screenshot"]),
	"freezecam:weapon": Item,
	"menu:callVote": iconButton("vote"),
	"menu:character": Character,
	"menu:event": sheet("Event", ["Scream Fortress", "Play the new maps"]),
	"menu:friends": sheet("Friends", [PLAYERS[1], PLAYERS[4], PLAYERS[6]]),
	"menu:mute": iconButton("speaker"),
	"menu:news": sheet("News", ["Patch notes", "Community update"]),
	"menu:newsButton": iconButton("news"),
	"menu:notifications": sheet("Notifications", ["New items received"]),
	"menu:notificationsButton": iconButton("bell"),
	"menu:questsButton": iconButton("contract"),
	"menu:rank": sheet("Casual rank", ["Level 42"]),
	"menu:rankModel": Badge,
	"menu:reportPlayer": iconButton("x"),
	"menu:requestCoach": iconButton("coach"),
	"menu:streamsButton": iconButton("tv"),
	"menu:topBar": TopBar,
	"menu:vr": sheet("VR mode"),
	"mvm:boss": sheet("Boss", ["Sergeant Crits"]),
	"mvm:summary": sheet("Wave complete", [
		"Credits collected $1150",
		"Missed $50",
	]),
	"mvm:upgradeStation": sheet("Upgrade station", [
		"Body",
		"Primary",
		"Secondary",
	]),
	"mvm:upgrades": sheet("Upgrades", ["Damage bonus", "Fire rate"]),
	"mvm:warning": Warning,
	"mvm:wave": Wave,
	"mvm:worldCurrency": Dropped,
	"scores:scoreboard.bluePlayers": Players,
	"scores:scoreboard.classModel": ClassModel,
	"scores:scoreboard.duelStats": sheet("Duel", ["You 2", PLAYERS[3]]),
	"scores:scoreboard.mvm": sheet("Mann vs. Machine"),
	"scores:scoreboard.redPlayers": Players,
	"scores:scoreboard.stats": Stats,
	"spectator:item": Item,
	"team:mapInfo": sheet("ctf_2fort", ["Capture the enemy intelligence"]),
	"team:spectate": Television,
	"winpanel:arenaWinPanel": sheet("BLU wins!", ["Arena"]),
	"winpanel:mvmWinPanel": sheet("Mission complete", ["Wave 7 / 7"]),
	"winpanel:winPanel.scores": TeamScores,
	...Object.fromEntries(
		Object.keys(CLASS_OF_BUTTON).map((id) => [`classes:${id}`, ClassButton])
	),
	"classes:model": ClassModel,
	"classes:tips": sheet("Soldier", [
		"Rocket jump to reach high places",
		"Your rockets hurt you too",
	]),
	...Object.fromEntries(Object.keys(DOORS).map((id) => [`team:${id}`, Door])),
	...Object.fromEntries(
		[
			"player1Badge",
			"player2Badge",
			"player3Badge",
			"killStreakPlayer1Badge",
		].map((id) => [`winpanel:winPanel.${id}`, Badge])
	),
	...Object.fromEntries(
		(
			[
				["achievements", "trophy"],
				["advanced", "wrench"],
				["coach", "coach"],
				["commentary", "mic"],
				["forums", "book"],
				["replay", "film"],
				["reportBug", "bug"],
				["settings", "gear"],
				["workshop", "wrench"],
				["quit", "power"],
				["chatToggle", "chat"],
			] as const
		).map(([id, icon]) => [`menu:${id}`, iconButton(icon)])
	),
};
