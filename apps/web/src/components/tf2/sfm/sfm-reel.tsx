"use client";

// The reel: the film's shots in a row. No timeline, no keyframes; a film is
// a few shots, and the camera glides from one to the next.

import type { TfClass } from "@hype/tf-stage";
import { HandIcon, PlusIcon, XIcon } from "lucide-react";

import { CHOICE, Choice } from "@/components/tf2/choice";
import { classTitle } from "../classes";
import { shotStart } from "./sfm-scene";
import { handOn, MAX_REEL, type ReelShot, shotLabel } from "./sfm-shots";

export function SfmReel({
	at,
	cls,
	onAdd,
	onPick,
	onRemove,
	reel,
	seconds,
	standId,
	backdrop,
}: {
	/** The shot the screen shows. */
	at: number;
	/** Who is in the frame. */
	cls: TfClass;
	onAdd: () => void;
	onPick: (index: number) => void;
	onRemove: (index: number) => void;
	reel: readonly ReelShot[];
	/** How long the film runs. */
	seconds: number;
	/** The set shown: a camera placed by hand belongs to one set. */
	standId: string;
	/** The CSS background of the frames: the set's tile. */
	backdrop: string;
}) {
	return (
		// From lg the reel is in the narrow side column: three cut the shot names.
		<ol
			aria-label="Shots"
			className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2"
		>
			{reel.map((shot, index) => (
				<li
					className="relative"
					// A reel may hold the same shot twice, so its place is its key.
					// biome-ignore lint/suspicious/noArrayIndexKey: see above
					key={`${index} ${shot.angle}`}
				>
					<Choice
						className="w-full p-1.5 pb-2 text-left"
						on={index === at}
						onClick={() => onPick(index)}
					>
						<span
							className="flex aspect-video items-end rounded-md p-2 font-display font-extrabold text-sm text-white uppercase leading-none"
							style={{ background: backdrop }}
						>
							{classTitle(cls)}
						</span>
						<span className="mt-1.5 flex items-baseline gap-1.5 px-0.5 text-sm">
							<b className="font-display font-extrabold">{index + 1}</b>
							{handOn(shot, standId) ? (
								<HandIcon
									aria-hidden
									className="size-3.5 shrink-0 self-center"
								/>
							) : null}
							<span className="truncate font-medium">
								{shotLabel(shot, standId)}
							</span>
							<span className="ml-auto shrink-0 text-xs tabular-nums opacity-75">
								{shotStart(index, reel.length, seconds).toFixed(1)} s
							</span>
						</span>
					</Choice>
					{reel.length > 1 ? (
						<button
							aria-label={`Remove shot ${index + 1}`}
							className="absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-full bg-black/55 text-white outline-none transition-colors hover:bg-black/80 focus-visible:ring-3 focus-visible:ring-ring"
							onClick={() => onRemove(index)}
							type="button"
						>
							<XIcon aria-hidden className="size-4" />
						</button>
					) : null}
				</li>
			))}
			{reel.length < MAX_REEL ? (
				<li>
					<button
						className={`${CHOICE} flex size-full min-h-24 flex-col items-center justify-center gap-1 font-medium text-sm`}
						onClick={onAdd}
						type="button"
					>
						<PlusIcon aria-hidden className="size-5" />
						Add a shot
					</button>
				</li>
			) : null}
		</ol>
	);
}
