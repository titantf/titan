"use client";

// The waves of a mission as a strip of cards (#1303): what each one sends and
// pays, in playing order. One is open below the strip; a grip, the buttons or
// the arrow keys put it in another place.

import { cn } from "@hype/ui/lib/utils";
import { useRef, useState } from "react";

import type { Wave } from "@/lib/mvm/mission";
import { summarizeWave } from "@/lib/mvm/mission-checks";
import { moveItem } from "@/lib/mvm/reorder";
import { tallyFaces } from "@/lib/mvm/squad";

import { CheckIcon, worstOf } from "./check-notes";
import { Grip } from "./list-actions";
import { useMissionScene } from "./mission-scene";
import { pieceAttribute } from "./piece";
import { AddWave } from "./preset-waves";
import { WaveRafmodMark } from "./rafmod-status";
import { FaceTally } from "./robot-face";
import { useSquadCarryTools } from "./squad-carry";
import { useStripDrag } from "./use-strip-drag";

const MAX_FACES = 8;

function WaveCardBody({ index, wave }: { index: number; wave: Wave }) {
	const { checks, templates } = useMissionScene();
	const worst = worstOf(checks.filter((check) => check.waveId === wave.id));
	const { credits } = summarizeWave(wave);
	return (
		<>
			<span className="flex w-full items-center gap-1.5 pr-8 font-semibold">
				Wave {index + 1}
				{worst ? <CheckIcon level={worst} /> : null}
				<WaveRafmodMark inButton waveId={wave.id} />
			</span>
			<span className="w-full flex-1">
				{wave.spawns.length > 0 ? (
					<FaceTally
						max={MAX_FACES}
						tally={tallyFaces(wave.spawns, templates)}
					/>
				) : (
					<span className="text-muted-foreground text-xs">No squads yet</span>
				)}
			</span>
			<span className="text-muted-foreground text-xs tabular-nums">
				{credits} credits
			</span>
		</>
	);
}

export function WaveStrip({
	onAdd,
	onOrder,
	onSelect,
	selected,
	waves,
}: {
	onAdd: () => void;
	onOrder: (waves: Wave[]) => void;
	onSelect: (id: string) => void;
	selected: string | undefined;
	waves: Wave[];
}) {
	const over = useSquadCarryTools()?.over;
	const scroller = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLOListElement>(null);
	const [said, setSaid] = useState("");
	const move = (from: number, to: number) => {
		onOrder(moveItem(waves, from, to));
		setSaid(`Wave ${from + 1} is now wave ${to + 1}.`);
	};
	const { drag, start } = useStripDrag(
		list,
		scroller,
		waves.map((wave) => wave.id),
		(id, to) =>
			move(
				waves.findIndex((wave) => wave.id === id),
				to
			)
	);
	return (
		<div data-wave-strip="">
			<p className="sr-only" role="status">
				{said}
			</p>
			<div
				className="scroll-fade-x -m-1 flex gap-2 overflow-x-auto p-1 pb-2"
				ref={scroller}
			>
				<ol className="relative flex gap-2" ref={list}>
					{waves.map((wave, i) => {
						const open = wave.id === selected;
						const held = drag?.id === wave.id;
						return (
							<li
								{...pieceAttribute("wave", wave.id)}
								className={cn(
									"relative w-44 shrink-0 scroll-mx-6 scroll-my-28",
									held && "z-10 opacity-90"
								)}
								data-card=""
								data-wave-drop={wave.id}
								key={wave.id}
								style={
									held ? { transform: `translateX(${drag.dx}px)` } : undefined
								}
							>
								<button
									aria-pressed={open}
									className={cn(
										"flex size-full min-h-32 flex-col items-start gap-2 rounded-xl p-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring",
										open
											? "bg-brand/20 ring-2 ring-brand-text"
											: "bg-card hover:bg-tint-strong",
										held && "shadow-lg",
										over === wave.id && "bg-tint-strong ring-2 ring-brand-text"
									)}
									onClick={() => onSelect(wave.id)}
									type="button"
								>
									<WaveCardBody index={i} wave={wave} />
								</button>
								<span className="absolute top-1 right-1">
									<Grip
										at={i}
										count={waves.length}
										label={`wave ${i + 1}`}
										onMove={(to) => move(i, to)}
										onPointerDown={start(wave.id)}
									/>
								</span>
							</li>
						);
					})}
					{typeof drag?.line === "number" ? (
						<li
							aria-hidden
							className="pointer-events-none absolute inset-y-2 z-20 w-0.5 -translate-x-1/2 rounded-full bg-brand"
							style={{ left: drag.line }}
						/>
					) : null}
				</ol>
				<AddWave onAdded={onSelect} onBlank={onAdd} />
			</div>
		</div>
	);
}
