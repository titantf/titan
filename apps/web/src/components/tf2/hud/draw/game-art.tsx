// The in-game panels TF2 draws in code rather than from labels and images:
// the kill feed, the crosshair glyphs, damage numbers, target IDs, building
// status, teammates, voice, notices, weapon slots and chat. Each draws inside
// its panel's box, with the panel's settings (the kill feed's lines, colours
// and font) as the game reads them. The objectives are in objective-art.tsx.

import { cn } from "@hype/ui/lib/utils";

import { inMoment, STATE_VALUES } from "@/lib/tf2/hud/moment";
import { faceFont, panelColour, panelFont, units } from "@/lib/tf2/hud/paint";
import { PLAYERS, sampleText } from "@/lib/tf2/hud/samples";
import {
	settingBool,
	settingColour,
	settingFont,
	settingNumber,
	settingText,
} from "@/lib/tf2/hud/setting-values";

import type { ArtProps, ArtTable } from "./context";
import { Icon } from "./icons";
import {
	at,
	Bar,
	Coin,
	FACES,
	FaceWords,
	HealthCross,
	Plate,
	Words,
} from "./kit";
import { OBJECTIVE_ART } from "./objective-art";
import { PanelText } from "./text";

const KILLS = [
	{ killer: 0, team: "red", victim: 1, weapon: "gun" },
	{ killer: 2, team: "blu", victim: 3, weapon: "skull" },
	{ killer: 4, team: "red", victim: 5, weapon: "gun" },
	{ killer: 6, local: true, team: "blu", victim: 7, weapon: "star" },
	{ killer: 8, team: "red", victim: 9, weapon: "gun" },
	{ killer: 10, team: "blu", victim: 11, weapon: "skull" },
] as const;

const MAX_LINES = 12;

/** HudDeathNotice: one line per kill, with every setting the game reads. */
function KillFeed({ ctx, element }: ArtProps) {
	const lines = Math.min(MAX_LINES, settingNumber(element, "lines", 4));
	const lineHeight = settingNumber(element, "lineHeight", 16);
	const spacing = settingNumber(element, "lineSpacing", 4);
	const radius = settingNumber(element, "cornerRadius", 3);
	const iconScale = settingNumber(element, "iconScale", 0.35);
	const right = settingBool(element, "rightAligned", true);
	const font = settingFont(element, "font", ctx.layout, FACES.small);
	const colours = {
		blu: settingColour(element, "blue"),
		red: settingColour(element, "red"),
	};
	const rows = Array.from({ length: lines }, (_, index) => {
		const kill = KILLS[index % KILLS.length];
		return { ...kill, key: index };
	});
	return (
		<span
			className={cn("hb-feed", right && "is-right")}
			style={{ gap: units(spacing) }}
		>
			{rows.map((row) => {
				const local = "local" in row;
				const other = row.team === "red" ? colours.blu : colours.red;
				return (
					<span
						className="hb-feed__line"
						key={row.key}
						style={{
							background: settingColour(
								element,
								local ? "localBackground" : "background"
							),
							borderRadius: units(radius),
							height: units(lineHeight),
						}}
					>
						<Words colour={colours[row.team]} font={font}>
							{PLAYERS[row.killer % PLAYERS.length]}
						</Words>
						<span
							className="hb-feed__icon"
							style={{
								color: settingColour(element, local ? "localText" : "icon"),
								height: units(lineHeight * (iconScale / 0.35) * 0.75),
							}}
						>
							<Icon name={row.weapon} />
						</span>
						<Words
							colour={local ? settingColour(element, "localText") : other}
							font={font}
						>
							{PLAYERS[row.victim % PLAYERS.length]}
						</Words>
					</span>
				);
			})}
		</span>
	);
}

/** The font TF2 draws the crosshair and hitmarker in when the layout picks none (the compiler's default). */
const GLYPH_FACE = { family: "TF2 Build", tall: 24, weight: 500 };

/** The crosshair or hitmarker: its characters in its font and colour, centred. */
function Glyph({ ctx, element, panel }: ArtProps) {
	const font = panelFont(panel, ctx.layout);
	return (
		<span className="hb-centre hb-fill">
			<FaceWords
				colour={panelColour(panel, ctx.layout, ctx.state)}
				ctx={ctx}
				face={GLYPH_FACE}
				style={
					font
						? { fontFamily: font.family, fontSize: units(font.size) }
						: undefined
				}
			>
				{settingText(element, "glyph", "+")}
			</FaceWords>
		</span>
	);
}

/** Damage you deal, floating over the enemy you hit, right of the crosshair. */
function DamageNumbers({ ctx, element, panel }: ArtProps) {
	const font = settingFont(element, "font", ctx.layout, FACES.number);
	const big = settingFont(element, "bigFont", ctx.layout, FACES.number);
	const centre = { x: panel.frame.wide / 2, y: panel.frame.tall / 2 };
	return (
		<>
			<Words
				className="hb-float"
				colour={settingColour(element, "damage") ?? "#ff2b2b"}
				font={font}
				style={at(centre.x + 60, centre.y - 80)}
			>
				-62
			</Words>
			<Words
				className="hb-float"
				colour={settingColour(element, "damage") ?? "#ff2b2b"}
				font={big}
				style={at(centre.x + 110, centre.y - 50)}
			>
				-117
			</Words>
		</>
	);
}

/** A player plate: avatar, name and health, as target IDs draw it. */
function TargetPlate({ ctx }: ArtProps) {
	return (
		<Plate className="hb-fill hb-row">
			<HealthCross ctx={ctx} value={150} />
			<FaceWords ctx={ctx} face={FACES.name}>
				{PLAYERS[4]}
			</FaceWords>
		</Plate>
	);
}

/** Units the game leaves between a target ID's avatar and the name. */
const AVATAR_GAP = 3;

/** A player's name, moved right past the avatar as the game moves it. */
export function TargetName(props: ArtProps) {
	const { ctx, element, panel } = props;
	const avatar = element.parts.find((part) => part.def.id === "avatar");
	const drawn =
		avatar?.shown &&
		inMoment(ctx.screen, avatar.target, avatar.defaults?.visible, ctx.state);
	const indent = drawn
		? avatar.frame.left + avatar.frame.wide + AVATAR_GAP - panel.frame.left
		: 0;
	return <PanelText {...props} indent={Math.max(0, indent)} />;
}

const BUILDINGS = [
	{ fill: 0.9, icon: "gun", level: 3, name: "Sentry" },
	{ fill: 0.7, icon: "wrench", level: 2, name: "Dispenser" },
	{ fill: 1, icon: "star", level: 1, name: "Entrance" },
	{ fill: 0.4, icon: "star", level: 1, name: "Exit" },
] as const;

/** The Engineer's building list, down the top left of the screen. */
function Buildings({ ctx }: ArtProps) {
	return (
		<span className="hb-stack" style={at(6, 60, 110)}>
			{BUILDINGS.map((building) => (
				<Plate className="hb-building" key={building.name}>
					<Icon name={building.icon} />
					<FaceWords ctx={ctx} face={FACES.label}>
						{building.name} {building.level}
					</FaceWords>
					<Bar fill={building.fill} />
				</Plate>
			))}
		</span>
	);
}

/** A meter on its own: the bow and the boss bars. */
function Meter({ element }: ArtProps) {
	return <Bar fill={element.def.id === "bowCharge" ? 0.7 : 0.55} />;
}

const TEAM_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"medic",
	"sniper",
] as const;

/** Every teammate and enemy along the top, either side of the timer. */
function TeamStatus({ panel }: ArtProps) {
	const middle = panel.frame.wide / 2;
	const tile = 16;
	return (
		<>
			{(["blu", "red"] as const).map((team) => (
				<span
					className={`hb-team hb-team--${team}`}
					key={team}
					style={at(
						team === "blu" ? middle - 64 - tile * 6 : middle + 64,
						4,
						tile * 6,
						tile
					)}
				>
					{TEAM_CLASSES.map((cls) => (
						<Coin cls={cls} key={cls} />
					))}
				</span>
			))}
		</>
	);
}

/** Players talking on voice chat, down the right. */
function Voice({ ctx, element }: ArtProps) {
	const wide = settingNumber(element, "itemWide", 100);
	return (
		<span className="hb-stack" style={at(0, 70, wide)}>
			{[1, 6].map((index) => (
				<Plate className="hb-row" key={index}>
					<Icon name="speaker" />
					<FaceWords ctx={ctx} face={FACES.label}>
						{PLAYERS[index]}
					</FaceWords>
				</Plate>
			))}
		</span>
	);
}

/** A notice across the screen: alerts, hints and killstreaks. */
function Notice({ ctx, element }: ArtProps) {
	const big = element.def.id === "streak";
	return (
		<span className="hb-centre hb-fill">
			<Plate className="hb-pad" style={big ? at(0, 330) : undefined}>
				<FaceWords ctx={ctx} face={big ? FACES.name : FACES.label}>
					{sampleText(ctx.screen, element.def, undefined, ctx.state)}
				</FaceWords>
			</Plate>
		</span>
	);
}

const WEAPONS = ["Rocket Launcher", "Shotgun", "Shovel"];

/** The weapon slots that open down the right when you switch weapons. */
function WeaponSelection({ ctx, panel }: ArtProps) {
	return (
		<span className="hb-stack" style={at(panel.frame.wide - 130, 140, 120)}>
			{WEAPONS.map((name, index) => (
				<Plate
					className="hb-slot"
					key={name}
					tone={index === 0 ? "tan" : "dark"}
				>
					<FaceWords ctx={ctx} face={FACES.smallNumber}>
						{index + 1}
					</FaceWords>
					<FaceWords ctx={ctx} face={FACES.label}>
						{name}
					</FaceWords>
				</Plate>
			))}
		</span>
	);
}

/** A panel of item slots: the quick switch and the inspect panel. */
function ItemSlots({ ctx }: ArtProps) {
	return (
		<Plate className="hb-fill hb-pad hb-stack">
			{WEAPONS.map((name) => (
				<Plate className="hb-slot" key={name} tone="deep">
					<Icon name="gun" />
					<FaceWords ctx={ctx} face={FACES.label}>
						{name}
					</FaceWords>
				</Plate>
			))}
		</Plate>
	);
}

/** The chat line you type into. */
function ChatInput({ ctx }: ArtProps) {
	return (
		<Plate className="hb-fill hb-row" tone="deep">
			<FaceWords ctx={ctx} face={FACES.small}>
				Say :
			</FaceWords>
		</Plate>
	);
}

/** The class you play, standing in for the 3D model. */
export function ClassModel({ ctx }: ArtProps) {
	return (
		<span className="hb-centre hb-fill hb-model">
			<Coin cls={ctx.state.cls} />
		</span>
	);
}

const CHAT = [
	{ name: PLAYERS[5], said: "uber ready, push left", team: "blu" },
	{ name: PLAYERS[0], said: "gg", team: "red" },
	{ name: PLAYERS[3], said: "sentry up on the bridge", team: "blu" },
] as const;

/** The last lines of chat, names in their team colour, in the chat font. */
function ChatLines({ ctx, panel }: ArtProps) {
	const font =
		panelFont(panel, ctx.layout) ?? faceFont(FACES.small, ctx.layout);
	const colour = panelColour(panel, ctx.layout, ctx.state);
	return (
		<span className="hb-chat hb-fill">
			{CHAT.map((line) => (
				<Words colour={colour} font={font} key={line.name}>
					<b className={`hb-chat__${line.team}`}>{line.name}</b> : {line.said}
				</Words>
			))}
		</span>
	);
}

/** A disguised Spy's weapon. */
function WeaponModel() {
	return (
		<span className="hb-centre hb-fill hb-ink">
			<Icon name="gun" />
		</span>
	);
}

export const GAME_ART: ArtTable = {
	...OBJECTIVE_ART,
	"game:alert": Notice,
	"game:bowCharge": Meter,
	"game:buildings": Buildings,
	"game:chat.history": ChatLines,
	"game:chat.input": ChatInput,
	"game:crosshair": Glyph,
	"game:damage": DamageNumbers,
	"game:disguise.model": WeaponModel,
	"game:healTarget": TargetPlate,
	"game:hint": Notice,
	"game:hitmarker": Glyph,
	"game:inspect": ItemSlots,
	"game:killfeed": KillFeed,
	"game:playerClass.model": ClassModel,
	"game:quickSwitch": ItemSlots,
	"game:spectatorTargetId": TargetPlate,
	"game:streak": Notice,
	"game:targetId.health": ({ ctx }) => (
		<span className="hb-centre hb-fill">
			<HealthCross ctx={ctx} value={STATE_VALUES.health.normal} />
		</span>
	),
	"game:targetId.name": TargetName,
	"game:teamStatus": TeamStatus,
	"game:voice": Voice,
	"game:weaponSelection": WeaponSelection,
};
