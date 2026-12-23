"use client";

import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useState } from "react";

import { ClassIcon } from "@/components/servers/player-faces";
import { TF_CLASSES, type TfClass } from "@/lib/class-avatar";
import type { WornModels } from "./look";
import { SAMPLE_EFFECTS, sampleLook } from "./sample-looks";
import { WornLook3D } from "./worn-look-3d";

export const CLASS_NAME: Record<TfClass, string> = {
	demoman: "Demoman",
	engineer: "Engineer",
	heavy: "Heavy",
	medic: "Medic",
	pyro: "Pyro",
	scout: "Scout",
	sniper: "Sniper",
	soldier: "Soldier",
	spy: "Spy",
};

const TEAMS = [
	{ label: "RED", value: "red" },
	{ label: "BLU", value: "blu" },
] as const;

/** The RED and BLU toggle. */
export function TeamToggle({
	team,
	onChange,
}: {
	team: "red" | "blu";
	onChange: (team: "red" | "blu") => void;
}) {
	return (
		<>
			{TEAMS.map((t) => (
				<button
					aria-pressed={t.value === team}
					className="worn-chip"
					data-team={t.value}
					key={t.value}
					onClick={() => onChange(t.value)}
					type="button"
				>
					{t.label}
				</button>
			))}
		</>
	);
}

/**
 * The lit room around one figure: a wall in the team colour with a spot
 * behind the head, a floor that takes the shadow, the figure, and an
 * optional name. `bar` sits over the bottom of the scene (the Wardrobe
 * dialog's controls); `children` go under it. `fill` makes the scene take
 * its parent's size instead of its own shape. Styles: worn-look.css.
 */
export function WornStageRoom({
	bar,
	children,
	figure,
	fill = false,
	hint = "Drag to turn",
	name,
	team,
}: {
	bar?: ReactNode;
	children?: ReactNode;
	figure: ReactNode;
	fill?: boolean;
	hint?: string;
	name?: string;
	team: "red" | "blu";
}) {
	return (
		<div
			className={cn("worn-stage", fill && "worn-stage-fill")}
			data-team={team}
		>
			<div className="worn-stage-scene">
				<span aria-hidden="true" className="worn-stage-floor" />
				{figure}
				{name ? <p className="worn-stage-name font-display">{name}</p> : null}
				<p className="worn-stage-hint">{hint}</p>
				{bar ? <div className="worn-stage-bar">{bar}</div> : null}
			</div>
			{children}
		</div>
	);
}

/** The room with a worn look's live figure in it. */
export function WornStageScene({
	models,
	name,
	label,
	fallback,
	turn = "spin",
	fill = false,
	bar,
	children,
}: {
	models: WornModels;
	name?: string;
	label: string;
	fallback?: ReactNode;
	turn?: "sway" | "spin" | "none";
	fill?: boolean;
	bar?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<WornStageRoom
			bar={bar}
			figure={
				<WornLook3D
					fallback={fallback}
					label={label}
					models={models}
					turn={turn}
				/>
			}
			fill={fill}
			name={name}
			team={models.team}
		>
			{children}
		</WornStageRoom>
	);
}

/**
 * The stage with every switch: class, RED and BLU, cosmetics on or off and
 * an unusual effect. Sample looks from the test conversion.
 */
export function WornLookStage({
	initialClass = "soldier",
}: {
	initialClass?: TfClass;
}) {
	const [tfClass, setTfClass] = useState<TfClass>(initialClass);
	const [team, setTeam] = useState<"red" | "blu">("red");
	const [dressed, setDressed] = useState(true);
	const [effect, setEffect] = useState<number | undefined>(undefined);
	return (
		<WornStageScene
			fallback={
				// The class silhouette while the model loads or when it cannot.
				// An <img> of this file drew nothing: it only holds a symbol.
				<ClassIcon className="text-white/35" tfClass={tfClass} />
			}
			label={`${CLASS_NAME[tfClass]} in ${team === "red" ? "RED" : "BLU"} colours, 3D model`}
			models={sampleLook(tfClass, team, dressed, effect)}
			name={CLASS_NAME[tfClass]}
		>
			<div className="worn-stage-controls">
				<fieldset className="worn-stage-row">
					<legend className="sr-only">Class</legend>
					{TF_CLASSES.map((c) => (
						<button
							aria-pressed={c === tfClass}
							className="worn-chip"
							key={c}
							onClick={() => setTfClass(c)}
							type="button"
						>
							{CLASS_NAME[c]}
						</button>
					))}
				</fieldset>
				<div className="worn-stage-row">
					<TeamToggle onChange={setTeam} team={team} />
					<button
						aria-pressed={dressed}
						className="worn-chip"
						onClick={() => setDressed((on) => !on)}
						type="button"
					>
						Cosmetics
					</button>
				</div>
				<fieldset className="worn-stage-row">
					<legend className="sr-only">Unusual effect</legend>
					<button
						aria-pressed={effect === undefined}
						className="worn-chip"
						onClick={() => setEffect(undefined)}
						type="button"
					>
						No effect
					</button>
					{SAMPLE_EFFECTS.map((e) => (
						<button
							aria-pressed={e.id === effect}
							className="worn-chip"
							key={e.id}
							onClick={() => setEffect(e.id)}
							type="button"
						>
							{e.name}
						</button>
					))}
				</fieldset>
			</div>
		</WornStageScene>
	);
}
