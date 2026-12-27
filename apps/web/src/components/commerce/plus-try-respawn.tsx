// Respawn effects on /plus (titan-cosmetics/respawn.sp, !re): your class in 3D
// with the game's own particle effect at their feet, played once as after a
// spawn, with a button to play it again. Loaded only when the perk is picked,
// with its list of effects.
"use client";

import { Label } from "@hype/ui/components/label";
import { RotateCcwIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { lobbyModels } from "@/components/servers/lobby/lobby-look";
import { CLASSES, classTitle } from "@/components/tf2/classes";
import { EffectPicker } from "@/components/tf2/item-look/effect-picker";
import type { Team } from "@/components/tf2-scene/screen/lines";
import { WornStageScene } from "@/components/worn-look/worn-look-stage";
import { prefersReducedMotion, subscribeReducedMotion } from "@/lib/a11y";

import {
	RESPAWN_TOTAL,
	type RespawnLook,
	respawnEffects,
} from "./plus-respawn";
import { RESPAWN_EFFECTS } from "./plus-respawn-effects";
import { ChipField } from "./plus-try-options";
import "@/tf2-scene.css";

const EFFECT_OPTIONS = RESPAWN_EFFECTS.map(([id, name]) => ({ id, name }));

const CLASS_OPTIONS = CLASSES.map(({ id, name }) => ({
	label: name,
	value: id,
}));

/** The figure stands still (worn-look-3d.tsx): there is nothing to replay. */
const standsStill = () =>
	prefersReducedMotion() || document.documentElement.hasAttribute("data-quiet");

/** Your class in the wardrobe's lit room as they spawn: drag to turn. */
export function RespawnStage({
	look,
	onReplay,
	team,
}: {
	look: RespawnLook;
	onReplay: () => void;
	team: Team;
}) {
	const still = useSyncExternalStore(
		subscribeReducedMotion,
		standsStill,
		() => true
	);
	const models = lobbyModels({ class: look.tfClass, items: [], team });
	const label = `Respawn effect on the ${classTitle(look.tfClass)}`;
	return (
		<figure aria-label={label} className="tf2-skin-stage tf2-effect-stage">
			{models ? (
				<WornStageScene
					bar={
						still ? null : (
							// Only once the figure is drawn: before that nothing plays.
							<button
								className="worn-chip hidden items-center gap-1.5 [.worn-look[data-state=ready]~.worn-stage-bar_&]:inline-flex"
								onClick={onReplay}
								type="button"
							>
								<RotateCcwIcon aria-hidden className="size-3.5" />
								Play again
							</button>
						)
					}
					fill
					label={`${label}, drag to turn`}
					models={{ ...models, effects: respawnEffects(look) }}
					turn="sway"
				/>
			) : null}
		</figure>
	);
}

/** The effect, as in the !re menu, and the class it is shown on. */
export function RespawnOptions({
	look,
	onLook,
}: {
	look: RespawnLook;
	onLook: (look: RespawnLook) => void;
}) {
	return (
		<>
			<div className="min-w-0 space-y-1.5">
				<Label htmlFor="plus-try-respawn-effect">Effect (!re)</Label>
				<EffectPicker
					className="sm:max-w-80"
					id="plus-try-respawn-effect"
					label="Respawn effect"
					onPick={(effect) =>
						onLook({ ...look, effect: effect ?? look.effect })
					}
					options={EFFECT_OPTIONS}
					placeholder="Pick an effect"
					value={look.effect}
				/>
				<p className="text-muted-foreground text-xs">
					{RESPAWN_EFFECTS.length} of the {RESPAWN_TOTAL} Titan+ effects can be
					shown here. The others play in game only.
				</p>
			</div>
			<ChipField
				label="On your class"
				onChange={(tfClass) => onLook({ ...look, tfClass })}
				options={CLASS_OPTIONS}
				value={look.tfClass}
			/>
		</>
	);
}
