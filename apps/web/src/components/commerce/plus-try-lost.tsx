// Lost trails on /plus (titan-plus/lost.sp, !lt): your class in 3D with the
// game's own particle effects on the points you pick, each on the class
// model's attachment the plugin parents it to (engine-effects.ts). Loaded
// only when the perk is picked, with its list of 405 effects.
"use client";

import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";

import { lobbyModels } from "@/components/servers/lobby/lobby-look";
import { CLASSES, classTitle } from "@/components/tf2/classes";
import type { Team } from "@/components/tf2-scene/screen/lines";
import { WornStageScene } from "@/components/worn-look/worn-look-stage";
import type { TfClass } from "@/lib/class-avatar";

import {
	LOST_HAND_CLASSES,
	LOST_POINTS,
	type LostLook,
	type LostPoint,
	lostEffects,
} from "./plus-lost";
import { LOST_EFFECTS } from "./plus-lost-effects";
import { ChipField } from "./plus-try-options";

const NONE = "0";

const EFFECT_OPTIONS = [
	{ label: "None", value: NONE },
	...LOST_EFFECTS.map(([id, label]) => ({ label, value: String(id) })),
];

const CLASS_OPTIONS = CLASSES.map(({ id, name }) => ({
	label: name,
	value: id,
}));

const POINT_OPTIONS = LOST_POINTS.map(({ attachment, label }) => ({
	label,
	value: attachment,
}));

const HAND_POINTS: ReadonlySet<LostPoint> = new Set<LostPoint>([
	"weapon_bone_L",
	"weapon_bone",
]);

const handNote = (tfClass: TfClass) =>
	`The ${classTitle(tfClass)}'s model has no hand point, so the game ` +
	"draws nothing there. The Scout, Soldier, Pyro and Spy have one.";

const nameOf = (id: number | undefined) =>
	LOST_EFFECTS.find(([effect]) => effect === id)?.[1];

/** Your class in the wardrobe's lit room with the effects on: drag to turn. */
export function LostStage({
	look,
	team,
	tfClass,
}: {
	look: LostLook;
	team: Team;
	tfClass: TfClass;
}) {
	const models = lobbyModels({ class: tfClass, items: [], team });
	const label = `Lost trails on the ${classTitle(tfClass)}`;
	return (
		<figure aria-label={label} className="tf2-skin-stage">
			{models ? (
				<WornStageScene
					fill
					label={`${label}, drag to turn`}
					models={{ ...models, effects: lostEffects(look) }}
					turn="sway"
				/>
			) : null}
		</figure>
	);
}

/** The class, the point being set and its effect, as in the !lt menu. */
export function LostOptions({
	look,
	onClass,
	onLook,
	onPoint,
	point,
	tfClass,
}: {
	look: LostLook;
	onClass: (tfClass: TfClass) => void;
	onLook: (look: LostLook) => void;
	onPoint: (point: LostPoint) => void;
	point: LostPoint;
	tfClass: TfClass;
}) {
	const pointName =
		LOST_POINTS.find((entry) => entry.attachment === point)?.label ?? "";
	const handless = HAND_POINTS.has(point) && !LOST_HAND_CLASSES.has(tfClass);
	const worn = LOST_POINTS.flatMap(({ attachment, label }) => {
		const name = nameOf(look[attachment]);
		return name ? [`${label}: ${name}`] : [];
	});
	return (
		<>
			<ChipField
				label="Point (!lt)"
				onChange={onPoint}
				options={POINT_OPTIONS}
				value={point}
			/>
			<div className="min-w-0 space-y-1.5">
				<Label htmlFor="plus-try-lost-effect">
					Effect on the {pointName.toLowerCase()}
				</Label>
				<OptionSelect
					className="sm:max-w-80"
					id="plus-try-lost-effect"
					onValueChange={(value) =>
						onLook({
							...look,
							[point]: value === NONE ? undefined : Number(value),
						})
					}
					options={EFFECT_OPTIONS}
					value={String(look[point] ?? NONE)}
				/>
				{handless ? (
					<p className="text-muted-foreground text-xs">{handNote(tfClass)}</p>
				) : null}
				<p className="text-muted-foreground text-xs">
					{worn.length > 0 ? worn.join(" · ") : "No effect on any point."}
				</p>
			</div>
			<ChipField
				label="On your class"
				onChange={onClass}
				options={CLASS_OPTIONS}
				value={tfClass}
			/>
		</>
	);
}
