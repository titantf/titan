"use client";

import "./advent.css";

import type { AdventCalendarView, AdventDoor } from "@hype/contracts/advent";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode, RefObject } from "react";
import { useMemo } from "react";

import { round1, seededRandom, XMAS } from "../shared/season";
import {
	NightSky,
	Pine,
	rollingPath,
	SnowGround,
} from "../shared/winter-backdrop";
import { doorLabel, glyphOf } from "./copy";
import { DoorArt, PlainWindow } from "./door-art";
import type { PlacedDoor } from "./layout";
import { buildScene, SCENE } from "./layout";
import { BuildingArt } from "./scene-parts";
import { BackRow, LampArt, TreeArt } from "./scene-props";

const { width: W, height: H, ground: G } = SCENE;

/** A percentage of the scene, three decimals. */
const pct = (value: number, of: number) =>
	`${Math.round((value / of) * 100_000) / 1000}%`;

/** Where a door's button (and anything anchored to the door) sits. */
export function doorBoxStyle(door: PlacedDoor, pad = 4) {
	return {
		height: pct(door.box.h + pad * 2, H),
		left: pct(door.box.x - pad, W),
		top: pct(door.box.y - pad, H),
		width: pct(door.box.w + pad * 2, W),
	};
}

/** The hills between the far roofs and the street, with a few pines. */
function MiddleGround() {
	const random = seededRandom(31);
	const near = rollingPath({
		amplitude: 34,
		baseY: 452,
		bottom: H,
		random,
		step: 170,
		width: W,
	});
	return (
		<>
			<path d={near} fill={XMAS.hill} />
			<Pine fill="#0f2147" height={86} snow x={724} y={470} />
			<Pine fill="#0f2147" height={64} snow x={756} y={462} />
			<Pine fill="#0f2147" height={98} snow x={852} y={474} />
		</>
	);
}

/**
 * The town at night. The 25 doors are real buttons laid over the drawing, in
 * date order in the document (so a keyboard or a screen reader walks them 1
 * to 25) and scattered over the buildings to the eye. `children` is drawn
 * over the scene, in the scene's own coordinates (the reward card).
 */
export function AdventScene({
	calendar,
	viewer,
	selected,
	busy,
	onPick,
	frameRef,
	children,
}: {
	calendar: AdventCalendarView;
	viewer: { playedTodaySeconds: number } | null;
	selected: number | null;
	/** The door being opened right now, if any. */
	busy: number | null;
	onPick: (day: number) => void;
	frameRef?: RefObject<HTMLDivElement | null>;
	children?: ReactNode;
}) {
	const layout = useMemo(() => buildScene(calendar.year), [calendar.year]);
	const byDay = new Map<number, AdventDoor>(
		calendar.doors.map((d) => [d.day, d])
	);
	const marker = layout.doors.find((d) => d.day === selected);
	return (
		<div className="adv-frame rounded-3xl" ref={frameRef}>
			<div className="adv-canvas">
				<svg
					aria-hidden="true"
					className="block size-full"
					focusable="false"
					viewBox={`0 0 ${W} ${H}`}
					xmlns="http://www.w3.org/2000/svg"
				>
					<defs>
						<radialGradient id="adv-halo">
							<stop offset="0.25" stopColor={XMAS.warm} stopOpacity="0.5" />
							<stop offset="1" stopColor={XMAS.warm} stopOpacity="0" />
						</radialGradient>
					</defs>
					<NightSky height={H} horizon={300} seed={calendar.year} width={W} />
					<path
						d={rollingPath({
							amplitude: 60,
							baseY: 372,
							bottom: H,
							random: seededRandom(5),
							step: 210,
							width: W,
						})}
						fill={XMAS.hillFar}
					/>
					<BackRow houses={layout.backRow} />
					<MiddleGround />
					{layout.buildings.map((b) => (
						<BuildingArt b={b} key={b.id}>
							{b.decor.map((slot) => (
								<PlainWindow
									key={`${slot.x}:${slot.y}`}
									slot={slot}
									trim={b.trim}
								/>
							))}
							{layout.doors
								.filter((door) => door.building === b.id)
								.map((door) => {
									const view = byDay.get(door.day);
									return (
										<DoorArt
											door={door}
											glyph={glyphOf(view?.reward ?? null)}
											key={door.day}
											snowReady={view?.snowReady ?? false}
											state={view?.state ?? "future"}
											trim={b.trim}
										/>
									);
								})}
						</BuildingArt>
					))}
					{layout.lamps.map((x) => (
						<LampArt key={x} x={x} />
					))}
					<TreeArt height={layout.tree.height} x={layout.tree.x} />
					<SnowGround height={H} width={W} y={G} />
					{marker ? (
						<path
							d={`M ${round1(marker.box.x + marker.box.w / 2 - 6)} ${marker.box.y - 15} l 6 7 l 6 -7`}
							fill="none"
							stroke={XMAS.warmPale}
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeWidth="2.6"
						/>
					) : null}
				</svg>
				{layout.doors.map((door) => {
					const view = byDay.get(door.day);
					if (!view) {
						return null;
					}
					return (
						<button
							aria-busy={busy === door.day ? true : undefined}
							aria-current={selected === door.day ? "true" : undefined}
							aria-label={doorLabel(view, viewer)}
							className={cn(
								"adv-hit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-white"
							)}
							data-day={door.day}
							data-state={view.state}
							key={door.day}
							onClick={() => onPick(door.day)}
							style={doorBoxStyle(door)}
							type="button"
						/>
					);
				})}
				{children}
			</div>
		</div>
	);
}

/** The placed door of a day in a year's scene (for anchoring the reward card). */
export function placedDoor(year: number, day: number): PlacedDoor | undefined {
	return buildScene(year).doors.find((d) => d.day === day);
}
