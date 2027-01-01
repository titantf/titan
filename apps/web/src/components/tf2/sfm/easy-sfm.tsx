"use client";

// Easy SFM: a call sheet of five choices, a stage that already looks right,
// and one Render button. Nobody keyframes anything. The film plays on
// @hype/tf-stage: the real class model in real TF2 items, standing in a real
// TF2 map or a studio set, TF2's own clips, and the render written out in
// the browser.

import type { LookId, SceneGaze, SfmStage, TfClass } from "@hype/tf-stage";
import type { Route } from "next";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ClassIcon } from "@/components/core/class-icon";
import { useReducedMotion } from "@/components/core/step-player/use-carousel";
import { SfmStep } from "@/components/tf2/sfm/sfm-step";
import { classTitle } from "../classes";
import { starterKit } from "../loadout-kit";
import { type LoadoutLink, readLoadout } from "../loadout-link";
import { loadoutHref } from "../loadouts/loadout-payload";
import { FilmRandomizer } from "../randomize/film-randomizer";
import type { FilmChoices } from "../randomize/roll-film";
import { rememberLoadout } from "../recent-loadouts";
import { useCatalog } from "../use-catalog";
import { SfmColumnGuide } from "./sfm-background";
import { SfmBlocking, SfmStageTools } from "./sfm-blocking";
import { SfmCamera } from "./sfm-camera";
import { lookStart, SfmGaze } from "./sfm-gaze";
import type { FilmLight } from "./sfm-light";
import { type Mark, type Marks, markOf } from "./sfm-mark";
import { SfmReel } from "./sfm-reel";
import { type OutputId, SfmRender } from "./sfm-render";
import { filmSeconds, sheetScene, shotStart } from "./sfm-scene";
import { findStand, OPENING_STAND, type Stand } from "./sfm-sets";
import { SfmSheet } from "./sfm-sheet";
import { shotSide } from "./sfm-shots";
import { type SfmStageState, SfmStageView } from "./sfm-stage-view";
import { SfmStands, standTile } from "./sfm-stands";
import { SfmTransport, type TimeListener } from "./sfm-transport";
import { SfmStageWait } from "./sfm-waiting";
import { SfmWardrobe } from "./sfm-wardrobe";
import { useBlocking } from "./use-sfm-blocking";
import { useReel } from "./use-sfm-reel";
import {
	type ScriptState,
	useClips,
	useLasting,
	useMaps,
	useSpotFrames,
} from "./use-sfm-stage";

/** The clip a class opens on, when it has it. */
const OPENING_CLIP = "proud";

/** The one line the stage shows when something it needs didn't come. A
 * failed stage that never came up is the device (no WebGL); one that is up
 * failed to load a model of the scene. */
function stageTrouble(
	state: SfmStageState,
	stageUp: boolean,
	catalog: string,
	script: ScriptState
): string {
	if (state === "failed") {
		return stageUp
			? "A model of this scene didn't load. Change a choice or reload to try again."
			: "This device can't draw the 3D stage.";
	}
	if (catalog === "failed") {
		return "The TF2 item list didn't load. Reload the page to try again.";
	}
	if (script === "failed") {
		return "This merc's moves didn't load. Pick another class or reload.";
	}
	return "";
}

/** What the stage says while it builds: a map counts up as it comes in. */
function waitingLine(stand: Stand, progress: number | undefined): string {
	if (stand.map && progress !== undefined && progress < 1) {
		const [name] = stand.name.split(",");
		return `Loading ${name} ${Math.round(progress * 100)}%`;
	}
	return "Setting the stage";
}

export function EasySfm() {
	// The loadout on the merc: brought by a link, or picked in the wardrobe.
	const [link, setLink] = useState<LoadoutLink | null>(null);
	const [cls, setCls] = useState<TfClass>("heavy");
	const [standId, setStandId] = useState(OPENING_STAND);
	// Where he was put by hand on each set; a set not here is on its spot.
	const [marks, setMarks] = useState<Marks>({});
	const [clipName, setClipName] = useState(OPENING_CLIP);
	const [look, setLook] = useState<LookId>("team");
	const [light, setLight] = useState<FilmLight>("own");
	const [output, setOutput] = useState<OutputId>("poster");
	// Where he looks; null leaves his head to his moves.
	const [gaze, setGaze] = useState<SceneGaze | null>(null);
	const [stage, setStage] = useState<SfmStage | null>(null);
	const [state, setState] = useState<SfmStageState>("loading");
	const [progress, setProgress] = useState<number | undefined>();
	const [problem, setProblem] = useState("");
	const clock = useRef<TimeListener | null>(null);
	// With reduced motion the film waits for Play instead of starting itself.
	const reducedMotion = useReducedMotion();
	const started = useRef<boolean>(reducedMotion);
	const { catalog, state: catalogState } = useCatalog(cls);
	const { clips, state: scriptState } = useClips(stage, cls);
	const maps = useMaps(stage);
	const { capture, frames } = useSpotFrames(stage);
	// Read through Next, not window.location: after "Film it" in the
	// builder, the client route lands before the address bar changes.
	const search = useSearchParams().toString();

	const wear = useCallback((next: LoadoutLink | null) => {
		setLink(next);
		if (next) {
			rememberLoadout(next);
			// A clip the new class lacks falls back to its opening one.
			setCls(next.cls);
		}
	}, []);

	useEffect(() => {
		const brought = readLoadout(search);
		if (brought) {
			wear(brought);
		}
	}, [search, wear]);

	const clip =
		clips.find((entry) => entry.name === clipName) ??
		clips.find((entry) => entry.name === OPENING_CLIP) ??
		clips[0];
	const worn = link?.cls === cls ? link : null;
	const stand = useMemo(() => findStand(standId, maps ?? []), [standId, maps]);
	const mark = markOf(marks, stand.id);
	const film = useReel(stage, stand.id, mark);
	const { at, reel } = film;
	const seconds = filmSeconds(clip, reel.length);
	const onMark = useCallback(
		(next: Mark) => setMarks((now) => ({ ...now, [stand.id]: next })),
		[stand.id]
	);
	const blocking = useBlocking(stage, {
		onGaze: setGaze,
		onMark,
		onShot: film.keep,
	});
	const side = shotSide(film.shot, stand.id);

	// The scene as text: it is loaded again when what it says changes, not
	// on every new object. It waits for the map list, so a film that opens
	// in a map doesn't draw a studio first.
	const scene = useMemo(() => {
		if (!(catalog && clip && maps)) {
			return "";
		}
		return JSON.stringify(
			sheetScene(
				{
					clip,
					cls,
					effect: worn?.effect ?? "",
					gaze,
					held: worn?.held ?? "primary",
					kit: worn?.kit ?? starterKit(catalog, cls),
					light,
					look,
					mark,
					reel,
					stand,
					team: worn?.team,
				},
				catalog
			)
		);
	}, [catalog, clip, cls, gaze, light, look, maps, mark, reel, stand, worn]);

	useEffect(() => {
		if (!(stage && scene)) {
			return;
		}
		let live = true;
		stage
			.load(JSON.parse(scene))
			.then(({ problems }) => {
				if (!live) {
					return;
				}
				setProblem(problems.join(". "));
				if (!started.current) {
					started.current = true;
					stage.play();
				}
				if (stand.map) {
					capture(stand.id);
				}
			})
			.catch(() => {
				if (live) {
					setProblem("This scene didn't load. Change a choice to try again.");
				}
			});
		return () => {
			live = false;
		};
	}, [capture, scene, stage, stand]);

	const onTime = useCallback((second: number) => clock.current?.(second), []);
	const onState = useCallback((next: SfmStageState, done?: number) => {
		setState(next);
		setProgress(next === "loading" ? done : undefined);
	}, []);

	function pickClass(next: TfClass) {
		setCls(next);
		setClipName(OPENING_CLIP);
	}

	function pickStand(id: string) {
		setStandId(id);
		// A free camera left in the last set would open inside this one's walls.
		blocking.setView("shot");
	}

	/** A roll, or the film from before it: every choice at once. */
	function putOn(next: FilmChoices) {
		setCls(next.cls);
		setClipName(next.clipName);
		setLight(next.light);
		setLook(next.look);
		film.open(next.reel);
		pickStand(next.standId);
	}

	function pickShot(index: number) {
		film.pick(index);
		if (stage?.scene) {
			stage.seek(shotStart(index, reel.length, seconds));
		}
	}

	function aimGaze(next: SceneGaze | null) {
		setGaze(next);
		blocking.look(next);
	}

	function keepView() {
		const kept = stage?.shot();
		if (kept) {
			film.keep(kept);
			blocking.setView("shot");
		}
	}

	const builder = (worn ? loadoutHref(worn) : `/loadout?c=${cls}`) as Route;
	const trouble = stageTrouble(
		state,
		Boolean(stage),
		catalogState,
		scriptState
	);
	// A move or a turn loads the scene again in a blink: only a wait that
	// lasts is worth a word.
	const waiting = useLasting(
		!trouble && (state === "loading" || (state === "ready" && !scene))
	);
	const live = Boolean(stage && scene && state !== "failed");

	return (
		<div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
			<div className="min-w-0 space-y-3 self-start lg:sticky lg:top-6">
				<div
					className="relative aspect-video overflow-hidden rounded-2xl"
					style={{ background: stand.swatch }}
				>
					<SfmStageView
						className="absolute inset-0 size-full"
						label={`${classTitle(cls)}, ${clip?.title ?? "idle"}, ${stand.name}`}
						onStage={setStage}
						onState={onState}
						onTime={onTime}
					/>
					{trouble ? (
						// No merc can be drawn: the class icon on the set's
						// colour, over whatever the canvas last drew. A model that
						// did not load was logged once where it failed.
						<div
							className="absolute inset-0 grid place-items-center"
							style={{ background: stand.swatch }}
						>
							<ClassIcon className="size-12" onDark tfClass={cls} />
						</div>
					) : null}
					{live && output === "background" ? <SfmColumnGuide /> : null}
					{live ? (
						<SfmStageTools
							aiming={blocking.tool === "look"}
							hint={
								!(waiting || trouble) &&
								(blocking.view === "free" ||
									blocking.tool === "look" ||
									!(stand.id in marks))
							}
							onKeep={keepView}
							onView={blocking.setView}
							shot={at + 1}
							view={blocking.view}
						/>
					) : null}
					{waiting ? (
						<SfmStageWait line={waitingLine(stand, progress)} />
					) : null}
					{trouble ? (
						<p
							className="absolute inset-x-3 bottom-3 max-w-sm rounded-lg bg-black/65 px-3 py-2 font-medium text-sm text-white"
							role="status"
						>
							{trouble}
						</p>
					) : null}
				</div>
				<div className="flex items-center gap-2">
					<SfmTransport
						autoPlay={!reducedMotion}
						listener={clock}
						seconds={seconds}
						stage={stage}
					/>
					<FilmRandomizer
						clips={clips}
						maps={maps}
						now={{
							clipName: clip?.name ?? clipName,
							cls,
							light,
							look,
							reel,
							standId: stand.id,
						}}
						onFilm={putOn}
						stage={stage}
					/>
				</div>
				<SfmBlocking
					cameraSide={side}
					disabled={!live}
					mark={mark}
					onReset={() => setMarks(({ [stand.id]: _gone, ...rest }) => rest)}
					onTurn={blocking.turn}
					stand={stand}
				>
					<SfmGaze
						disabled={!live}
						facesCamera={Math.cos(mark.facing - side) >= 0}
						gaze={gaze}
						onGaze={aimGaze}
						onLook={(id) => {
							const next = lookStart(id, gaze);
							blocking.setTool(next.tool);
							aimGaze(next.gaze);
						}}
					/>
				</SfmBlocking>
				<SfmCamera
					at={at}
					disabled={!live}
					onAngle={film.setAngle}
					onLens={film.setLens}
					onMove={film.move}
					onReset={film.reset}
					onZoom={film.setZoom}
					shot={film.shot}
					standId={stand.id}
				/>
				{problem ? (
					<p className="text-muted-foreground text-sm" role="status">
						{problem}
					</p>
				) : null}
				<SfmRender
					name={`titan-${cls}-${clip?.name ?? "idle"}`}
					onOutput={setOutput}
					stage={stage}
				/>
			</div>

			<div className="min-w-0 space-y-3">
				<SfmSheet
					clip={clip}
					clips={clips}
					cls={cls}
					light={light}
					look={look}
					onClass={pickClass}
					onClip={setClipName}
					onLight={setLight}
					onLook={setLook}
					script={scriptState}
					stands={
						<SfmStands
							frames={frames}
							maps={maps}
							onStand={pickStand}
							stand={stand}
						/>
					}
					wardrobe={
						<SfmWardrobe
							builder={builder}
							cls={cls}
							onWear={wear}
							worn={worn}
						/>
					}
				/>
				<SfmStep n={5} title="Shots">
					<SfmReel
						at={at}
						backdrop={standTile(stand, frames)}
						cls={cls}
						onAdd={film.add}
						onPick={pickShot}
						onRemove={film.remove}
						reel={reel}
						seconds={seconds}
						standId={stand.id}
					/>
				</SfmStep>
			</div>
		</div>
	);
}
