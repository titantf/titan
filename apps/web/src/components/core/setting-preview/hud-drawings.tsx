import { SwordsIcon } from "lucide-react";
import type { ComponentType } from "react";

import type { HudDrawing } from "@/lib/setting-previews";

import { iconOf } from "./icons";
import { LevelHudPlace } from "./place-drawing";
import {
	Box,
	type DrawingProps,
	Figure,
	GameScreen,
	Ghost,
	Mark,
	Meter,
	Part,
	Word,
} from "./shapes";
import { StrangeHud } from "./strange-drawing";

/* ------------------------------------ hud ----------------------------------- */

/** The two lines under the crosshair about the player you look at. */
function TargetHud({ on }: DrawingProps) {
	return (
		<GameScreen>
			<Figure x={56} y={56} />
			<Part h={17} on={on} w={48} x={32} y={54}>
				<Box className="fill-brand" h={3.5} w={38} x={37} y={58} />
				<Box className="fill-foreground/50" h={3.5} w={24} x={44} y={64} />
			</Part>
		</GameScreen>
	);
}

/** The same lines about yourself, a few seconds after you respawn. */
function TargetHudSpawn({ on }: DrawingProps) {
	return (
		<GameScreen>
			<Part h={17} on={on} w={48} x={32} y={54}>
				<Box className="fill-brand" h={3.5} w={24} x={37} y={58} />
				<Box className="fill-foreground/50" h={3.5} w={17} x={37} y={64} />
				<Word className="fill-brand-text" x={65} y={66}>
					5s
				</Word>
			</Part>
		</GameScreen>
	);
}

type LevelLine = "bar" | "level" | "xp";

/** The lines of each Level Hud choice, in the setting's order. */
const LEVEL_HUD: readonly (readonly LevelLine[])[] = [
	[],
	["level", "bar"],
	["level", "xp"],
	["bar"],
	["xp"],
	["level"],
];

function LevelHudLine({ line, y }: { line: LevelLine; y: number }) {
	if (line === "bar") {
		return <Meter part={0.6} w={42} x={9} y={y + 2.5} />;
	}
	return (
		<Word
			className={line === "level" ? "fill-brand-text" : undefined}
			x={9}
			y={y + 7}
		>
			{line === "level" ? "Level 25" : "620/1000"}
		</Word>
	);
}

function LevelHud({ value }: DrawingProps) {
	const lines = LEVEL_HUD[Number(value)] ?? [];
	return (
		<GameScreen>
			<Part
				h={lines.length > 0 ? lines.length * 10 + 5 : 25}
				on={lines.length > 0}
				w={52}
				x={4}
				y={4}
			>
				{lines.map((line, index) => (
					<LevelHudLine key={line} line={line} y={7 + index * 10} />
				))}
			</Part>
		</GameScreen>
	);
}

/** How bright the cells of the bar are in each animation, standing still. */
const CELLS: readonly (readonly number[])[] = [
	[1, 1, 1, 1, 1, 0.2, 0.2, 0.2],
	[0.3, 0.45, 0.6, 0.8, 1, 0.2, 0.2, 0.2],
	[1, 0.8, 0.6, 0.45, 0.3, 0.2, 0.2, 0.2],
	[1, 0.3, 0.8, 0.2, 1, 0.5, 0.2, 0.7],
];
const CELL_SECONDS = 1.6;
const MATRIX = 3;
const INVERSE = 2;

/** When a cell lights up: one after the other, backwards, or all over. */
function cellStart(animation: number, index: number): number {
	if (animation === MATRIX) {
		return (index * 0.7) % CELL_SECONDS;
	}
	return (animation === INVERSE ? 7 - index : index) * (CELL_SECONDS / 8);
}

function LevelHudAnimation({ moving, value }: DrawingProps) {
	const animation = Number(value);
	const cells = CELLS[animation] ?? CELLS[0] ?? [];
	return (
		<GameScreen>
			<Part h={25} on w={62} x={4} y={4}>
				<Word x={9} y={14}>
					Level 25
				</Word>
				{cells.map((opacity, index) => {
					const x = 9 + index * 6.5;
					return (
						<rect
							className="fill-brand"
							height={5}
							key={x}
							opacity={opacity}
							rx={1}
							width={5}
							x={x}
							y={19}
						>
							{moving && animation > 0 ? (
								<animate
									attributeName="opacity"
									begin={`${cellStart(animation, index) - CELL_SECONDS}s`}
									dur={`${CELL_SECONDS}s`}
									repeatCount="indefinite"
									values="1;0.2;0.2;1"
								/>
							) : null}
						</rect>
					);
				})}
			</Part>
		</GameScreen>
	);
}

function LevelHudPercent({ on }: DrawingProps) {
	return (
		<GameScreen>
			<Word x={6} y={14}>
				Level 25
			</Word>
			<Meter part={0.6} w={42} x={6} y={20} />
			<Part h={14} on={on} w={27} x={52} y={14}>
				<Word className="fill-brand-text" middle x={65.5} y={24}>
					62%
				</Word>
			</Part>
		</GameScreen>
	);
}

function LevelHudTitle({ on }: DrawingProps) {
	return (
		<GameScreen>
			<Word x={6} y={14}>
				Level 25
			</Word>
			<Meter part={0.6} w={36} x={6} y={20} />
			<Part h={14} on={on} w={36} x={44} y={4}>
				<Word className="fill-brand-text" middle x={62} y={14}>
					Titan
				</Word>
			</Part>
		</GameScreen>
	);
}

/** "titan.tf" beside the health, where the plugin puts it after a spawn. */
function Logo({ on }: DrawingProps) {
	return (
		<GameScreen>
			<Part h={13} on={on} w={38} x={25} y={68}>
				<Word className="fill-brand-text" middle x={44} y={77}>
					titan.tf
				</Word>
			</Part>
		</GameScreen>
	);
}

/* ------------------------------- center panel ------------------------------- */

const DROP_LINES: readonly (readonly string[])[] = [
	[],
	["+5", "+10", "+15"],
	["+30"],
	["1,250"],
];

/** Off, every drop, one line for them all, or what you have now. */
function Drops({ id, value }: DrawingProps) {
	const lines = DROP_LINES[Number(value)] ?? [];
	return (
		<GameScreen weapon={false}>
			<Part
				h={Math.max(lines.length, 1) * 9 + 5}
				on={lines.length > 0}
				w={44}
				x={34}
				y={50}
			>
				{lines.map((text, index) => (
					<g key={text}>
						<Mark icon={iconOf(id)} size={8} x={38} y={52.5 + index * 9} />
						<Word x={49} y={59.5 + index * 9}>
							{text}
						</Word>
					</g>
				))}
			</Part>
		</GameScreen>
	);
}

/** One line of progress under the crosshair. */
function Progress({ id, on }: DrawingProps) {
	return (
		<GameScreen weapon={false}>
			<Part h={16} on={on} w={58} x={27} y={52}>
				<Mark icon={iconOf(id)} size={10} x={31} y={55} />
				<Meter part={0.7} w={36} x={44} y={58.5} />
			</Part>
		</GameScreen>
	);
}

const CLOCKS = ["12:34.567 (+1:05.123)", "1:05.123", "12:34.567"] as const;

/** The clock in MvM: the run's time with the wave's in brackets, or one of them, over the wave. */
function MvmTimer({ id, on, value }: DrawingProps) {
	// The choice of the clock has no Off: its first option is both.
	const clock = id === "mvmTimerClock" ? Number(value) : 0;
	const lines = [CLOCKS[clock] ?? CLOCKS[0], "[Wave 5]"];
	return (
		<GameScreen weapon={false}>
			<Part
				h={lines.length * 10 + 5}
				on={on || id === "mvmTimerClock"}
				w={clock === 0 ? 94 : 56}
				x={clock === 0 ? 9 : 28}
				y={50}
			>
				{lines.map((text, index) => (
					<Word key={text} middle x={56} y={60 + index * 10}>
						{text}
					</Word>
				))}
			</Part>
		</GameScreen>
	);
}

/* -------------------------------- right panel ------------------------------- */

const RIGHT = { w: 38, x: 70, y: 6 };

/** Auto sorts what you track by how far it is; Manual keeps your order. */
function SidePanel({ value }: DrawingProps) {
	const parts = Number(value) === 1 ? [0.9, 0.6, 0.3] : [0.3, 0.9, 0.6];
	return (
		<GameScreen weapon={false}>
			<Part {...RIGHT} h={36} on>
				{parts.map((part, index) => (
					<g key={part}>
						<Box h={2.5} w={18} x={75} y={10 + index * 10.5} />
						<Meter part={part} w={28} x={75} y={14.5 + index * 10.5} />
					</g>
				))}
			</Part>
		</GameScreen>
	);
}

function PanelBlock({ y }: { y: number }) {
	return (
		<>
			<Box className="fill-foreground/50" h={3} w={20} x={75} y={y} />
			<Meter part={0.6} w={28} x={75} y={y + 5} />
		</>
	);
}

/** One page at a time (the dots), or all of them under each other. */
function PanelMode({ value }: DrawingProps) {
	const all = Number(value) === 1;
	return (
		<GameScreen weapon={false}>
			<Part {...RIGHT} h={all ? 56 : 24} on>
				<PanelBlock y={11} />
				{all ? (
					<>
						<PanelBlock y={24} />
						<PanelBlock y={37} />
						<PanelBlock y={50} />
					</>
				) : (
					<>
						<circle className="fill-brand" cx={83} cy={25} r={1.8} />
						<circle className="fill-foreground/30" cx={89} cy={25} r={1.8} />
						<circle className="fill-foreground/30" cx={95} cy={25} r={1.8} />
					</>
				)}
			</Part>
		</GameScreen>
	);
}

function PanelInterval({ value }: DrawingProps) {
	return (
		<GameScreen weapon={false}>
			<Part {...RIGHT} h={32} on>
				<PanelBlock y={11} />
				<Word className="fill-brand-text" middle size={11} x={89} y={33}>
					{`${value}s`}
				</Word>
			</Part>
		</GameScreen>
	);
}

/** The settings that count or list players, and which number is the list. */
const LIST_AT: Readonly<Record<string, number>> = {
	reanimators: 2,
	spectators: 1,
};

function CountOrList({ id, on, value }: DrawingProps) {
	const list = Number(value) === LIST_AT[id];
	return (
		<GameScreen weapon={false}>
			<Part {...RIGHT} h={list ? 34 : 17} on={on}>
				<Mark icon={iconOf(id)} size={11} x={74} y={9} />
				{list ? (
					<>
						<Box className="fill-foreground/50" h={3} w={15} x={88} y={13} />
						<Box className="fill-foreground/50" h={3} w={28} x={75} y={24} />
						<Box className="fill-foreground/50" h={3} w={22} x={75} y={31} />
					</>
				) : (
					<Word size={11} x={90} y={18.5}>
						3
					</Word>
				)}
			</Part>
		</GameScreen>
	);
}

/** One line of the right panel. */
function SideRow({ id, on }: DrawingProps) {
	return (
		<GameScreen weapon={false}>
			<Box h={3} w={26} x={82} y={8} />
			<Box h={3} w={18} x={90} y={14} />
			<Part {...RIGHT} h={17} on={on} y={21}>
				<Mark icon={iconOf(id)} size={10} x={74} y={24.5} />
				<Meter part={0.7} w={18} x={87} y={28} />
			</Part>
		</GameScreen>
	);
}

/** A piece of the MvM times: its line, and the setting that hides it. */
interface MvmTime {
	id?: string;
	row: number;
	text: string;
	w: number;
	x: number;
}

/** As in the game: the wave, a blank line and the mission, each with its stars, PR and WR. */
const MVM_TIMES: readonly MvmTime[] = [
	{ row: 0, text: "Wave 5", w: 28, x: 15 },
	{ id: "mvmTimesStars", row: 0, text: "★★★★ 1:30", w: 61, x: 46 },
	{ id: "mvmTimesPr", row: 1, text: "PR 2:31.250 (-1:26.127)", w: 92, x: 15 },
	{ id: "mvmTimesWr", row: 2, text: "WR 2:05.400 (-1:00.277)", w: 92, x: 15 },
	{ row: 4, text: "Mission", w: 28, x: 15 },
	{ id: "mvmTimesStars", row: 4, text: "★★★★★ 36:00", w: 61, x: 46 },
	{ id: "mvmTimesPr", row: 5, text: "PR 48:10.250 (-35:35.683)", w: 92, x: 15 },
	{ id: "mvmTimesWr", row: 6, text: "WR 41:02.900 (-28:28.333)", w: 92, x: 15 },
];

const MVM_PANEL = { h: 76, w: 96, x: 12, y: 3 };
const MVM_LINE = 10.5;

/** The times to beat and the stars you still get: all, or one kind of them. */
function MvmTimes({ id, on }: DrawingProps) {
	const word = ({ row, text, x }: MvmTime) => (
		<Word key={text} size={6.5} x={x} y={12 + row * MVM_LINE}>
			{text}
		</Word>
	);
	if (id === "mvmTimes") {
		return (
			<GameScreen weapon={false}>
				<Part {...MVM_PANEL} on={on}>
					{MVM_TIMES.map(word)}
				</Part>
			</GameScreen>
		);
	}
	return (
		<GameScreen weapon={false}>
			<Box {...MVM_PANEL} className="fill-background" />
			{MVM_TIMES.map((line) =>
				line.id === id ? (
					<Part
						h={10}
						key={line.text}
						on={on}
						w={line.w}
						x={line.x - 2}
						y={4 + line.row * MVM_LINE}
					>
						{word(line)}
					</Part>
				) : (
					word(line)
				)
			)}
		</GameScreen>
	);
}

/* ------------------------------------ items --------------------------------- */

/** The streak you spawn with, over your ammo. */
function Killstreak({ on, value }: DrawingProps) {
	return (
		<GameScreen>
			{on ? (
				<Part h={18} on w={42} x={66} y={50}>
					<Mark icon={SwordsIcon} size={11} x={70} y={53.5} />
					<Word size={10} x={84} y={62.5}>
						{value}
					</Word>
				</Part>
			) : (
				<Ghost h={18} w={42} x={66} y={50} />
			)}
		</GameScreen>
	);
}

export const HUD_DRAWINGS: Record<HudDrawing, ComponentType<DrawingProps>> = {
	countOrList: CountOrList,
	drops: Drops,
	killstreak: Killstreak,
	levelHud: LevelHud,
	levelHudAnimation: LevelHudAnimation,
	levelHudPercent: LevelHudPercent,
	levelHudPlace: LevelHudPlace,
	levelHudTitle: LevelHudTitle,
	logo: Logo,
	mvmTimer: MvmTimer,
	mvmTimes: MvmTimes,
	panelInterval: PanelInterval,
	panelMode: PanelMode,
	progress: Progress,
	sidePanel: SidePanel,
	sideRow: SideRow,
	strangeHud: StrangeHud,
	targetHud: TargetHud,
	targetHudSpawn: TargetHudSpawn,
};
