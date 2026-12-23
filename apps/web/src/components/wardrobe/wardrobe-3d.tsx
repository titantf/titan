"use client";

import type { WardrobeItemDto } from "@hype/contracts/wardrobe";
import type { MercSpec } from "@hype/tf-stage";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import {
	CLASS_NAME,
	TeamToggle,
	WornStageRoom,
	WornStageScene,
} from "@/components/worn-look/worn-look-stage";
import { useLook } from "@/hooks/use-look";
import { accentTeam, type FigureTeam } from "@/lib/accent";
import { TF_CLASSES, type TfClass } from "@/lib/class-avatar";
import {
	wardrobeFitsEveryClass,
	wardrobeMerc,
	wardrobeModels,
	wardrobeTurn,
} from "./wardrobe-models";

const MercStageView = dynamic(
	() => import("@/components/tf2/merc-stage-view").then((m) => m.MercStageView),
	{ loading: () => null, ssr: false }
);

/** The merc in one of TF2's animations; the picture until he is in, and when
 * he cannot be drawn. */
function WardrobeMerc({
	label,
	picture,
	spec,
}: {
	label: string;
	picture: ReactNode;
	spec: MercSpec;
}) {
	const [state, setState] = useState<MercStageState>("loading");
	// Once he stands there, he stays while the next class loads.
	const [stood, setStood] = useState(false);
	return (
		<>
			<MercStageView
				className="worn-card-canvas"
				label={label}
				onState={(next) => {
					setState(next);
					setStood(
						(before) => next !== "failed" && (before || next === "ready")
					);
				}}
				spec={spec}
			/>
			{stood && state !== "failed" ? null : (
				<div className="worn-card-cover">{picture}</div>
			)}
		</>
	);
}

/**
 * A Wardrobe item on a live 3D figure: a stance holds its pose, a taunt or
 * animated avatar plays, an unusual effect burns over the hat. It stands in
 * the team of the viewer's accent; RED and BLU switch it, and most items can
 * be tried on every class. `picture` (the item's still or clip) shows while
 * the model loads and when it cannot.
 */
export function Wardrobe3D({
	item,
	picture,
}: {
	item: WardrobeItemDto;
	picture: ReactNode;
}) {
	const { look } = useLook();
	// Until the player picks a team, the team of their accent (#463).
	const [picked, setTeam] = useState<FigureTeam | null>(null);
	const team = picked ?? accentTeam(look.accent);
	const [tfClass, setTfClass] = useState<TfClass>("soldier");
	const everyClass = wardrobeFitsEveryClass(item);
	const shown = everyClass ? tfClass : "soldier";
	const step = (by: number) => {
		const at = TF_CLASSES.indexOf(tfClass);
		const next = TF_CLASSES[(at + by + TF_CLASSES.length) % TF_CLASSES.length];
		if (next) {
			setTfClass(next);
		}
	};
	const bar = (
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
					<span aria-live="polite" className="worn-stage-class" role="status">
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
	);
	const label = `${item.name} on the ${CLASS_NAME[shown]}, ${team === "red" ? "RED" : "BLU"}, 3D model`;
	const merc = wardrobeMerc(item, shown, team);
	if (merc) {
		return (
			<WornStageRoom
				bar={bar}
				figure={<WardrobeMerc label={label} picture={picture} spec={merc} />}
				fill
				hint="Drag to turn, tap to jump"
				team={team}
			/>
		);
	}
	const models = wardrobeModels(item, shown, team);
	if (!models) {
		return picture;
	}
	return (
		<WornStageScene
			bar={bar}
			fallback={picture}
			fill
			label={label}
			models={models}
			turn={wardrobeTurn(item)}
		/>
	);
}
