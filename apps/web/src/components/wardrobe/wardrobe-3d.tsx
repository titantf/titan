"use client";

import type { WardrobeItemDto } from "@hype/contracts/wardrobe";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import {
	CLASS_NAME,
	TeamToggle,
	WornStageScene,
} from "@/components/worn-look/worn-look-stage";
import type { TfClass } from "@/lib/class-avatar";
import { TF_CLASSES } from "@/lib/class-avatar";
import { wardrobeFitsEveryClass, wardrobeModels } from "./wardrobe-models";

/**
 * A Wardrobe item on a live 3D figure: a stance holds its pose, a taunt or
 * animated avatar plays, an unusual effect burns over the hat. RED and BLU
 * switch the team; an effect can be tried on every class. `picture` (the
 * item's still or clip) shows while the model loads and when it cannot.
 */
export function Wardrobe3D({
	item,
	picture,
}: {
	item: WardrobeItemDto;
	picture: ReactNode;
}) {
	const [team, setTeam] = useState<"red" | "blu">("red");
	const [tfClass, setTfClass] = useState<TfClass>("soldier");
	const models = wardrobeModels(item, tfClass, team);
	if (!models) {
		return picture;
	}
	const everyClass = wardrobeFitsEveryClass(item);
	const shown = everyClass ? tfClass : "soldier";
	const step = (by: number) => {
		const at = TF_CLASSES.indexOf(tfClass);
		const next = TF_CLASSES[(at + by + TF_CLASSES.length) % TF_CLASSES.length];
		if (next) {
			setTfClass(next);
		}
	};
	return (
		<WornStageScene
			bar={
				<>
					<span className="worn-stage-row">
						<TeamToggle onChange={setTeam} team={team} />
					</span>
					{everyClass ? (
						<span className="worn-stage-row worn-stage-stepper">
							<button
								aria-label="Previous class"
								className="worn-chip worn-chip-icon"
								onClick={() => step(-1)}
								type="button"
							>
								<ChevronLeftIcon aria-hidden="true" className="size-4" />
							</button>
							<span
								aria-live="polite"
								className="worn-stage-class"
								role="status"
							>
								{CLASS_NAME[tfClass]}
							</span>
							<button
								aria-label="Next class"
								className="worn-chip worn-chip-icon"
								onClick={() => step(1)}
								type="button"
							>
								<ChevronRightIcon aria-hidden="true" className="size-4" />
							</button>
						</span>
					) : null}
				</>
			}
			fallback={picture}
			fill
			label={`${item.name} on the ${CLASS_NAME[shown]}, ${team === "red" ? "RED" : "BLU"}, 3D model`}
			models={models}
			turn={item.kind === "taunt" ? "none" : "spin"}
		/>
	);
}
