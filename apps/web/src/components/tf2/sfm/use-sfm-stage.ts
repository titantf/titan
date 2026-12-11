"use client";

// What Easy SFM reads off its stage: the clips a class can play, the TF2
// maps the site has, and a small frame of each map spot once the stage has
// stood there, for the set's tiles and the reel.

import type { ClipInfo, MapInfo, SfmStage, TfClass } from "@hype/tf-stage";
import { useCallback, useEffect, useRef, useState } from "react";

import { reportModelFailure } from "@/lib/model-failure";

/** Where reading a class's clips stands. */
export type ScriptState = "reading" | "ready" | "failed";

/** The clips the stage can play for a class; empty while it reads them,
 * and empty with "failed" when the class's moves didn't load. */
export function useClips(
	stage: SfmStage | null,
	cls: TfClass
): { clips: ClipInfo[]; state: ScriptState } {
	const [script, setScript] = useState<{
		clips: ClipInfo[];
		cls: TfClass;
	} | null>(null);
	useEffect(() => {
		if (!stage) {
			return;
		}
		let live = true;
		stage
			.clips(cls)
			.catch((error: unknown): ClipInfo[] => {
				reportModelFailure("sfm stage", `the ${cls}'s moves: ${error}`);
				return [];
			})
			.then((found) => {
				if (live) {
					setScript({ clips: found, cls });
				}
			});
		return () => {
			live = false;
		};
	}, [cls, stage]);
	if (script?.cls !== cls) {
		return { clips: [], state: "reading" };
	}
	return {
		clips: script.clips,
		state: script.clips.length > 0 ? "ready" : "failed",
	};
}

/** The site's TF2 maps; null until the stage has read the list (an empty
 * list when there is none or it didn't read). */
export function useMaps(stage: SfmStage | null): MapInfo[] | null {
	const [maps, setMaps] = useState<MapInfo[] | null>(null);
	useEffect(() => {
		if (!stage) {
			return;
		}
		let live = true;
		stage.maps().then((found) => {
			if (live) {
				setMaps(found);
			}
		});
		return () => {
			live = false;
		};
	}, [stage]);
	return maps;
}

/** True once `on` has stayed true for `ms`; false as soon as it is not. */
export function useLasting(on: boolean, ms = 300): boolean {
	const [lasted, setLasted] = useState(false);
	useEffect(() => {
		if (!on) {
			setLasted(false);
			return;
		}
		const timer = setTimeout(() => setLasted(true), ms);
		return () => clearTimeout(timer);
	}, [on, ms]);
	return on && lasted;
}

const FRAME_WIDTH = 320;
const FRAME_HEIGHT = 180;

/** Frames the stage drew of map spots, by stand id, and `capture` to take
 * one of the spot on screen now. Each spot is taken once a visit. */
export function useSpotFrames(stage: SfmStage | null): {
	capture: (standId: string) => void;
	frames: Readonly<Record<string, string>>;
} {
	const [frames, setFrames] = useState<Readonly<Record<string, string>>>({});
	const taken = useRef(new Set<string>());
	const urls = useRef<string[]>([]);

	useEffect(
		() => () => {
			for (const url of urls.current) {
				URL.revokeObjectURL(url);
			}
		},
		[]
	);

	const capture = useCallback(
		(standId: string) => {
			if (!stage || taken.current.has(standId)) {
				return;
			}
			taken.current.add(standId);
			stage
				.still(FRAME_WIDTH, FRAME_HEIGHT)
				.then((blob) => {
					const url = URL.createObjectURL(blob);
					urls.current.push(url);
					setFrames((now) => ({ ...now, [standId]: url }));
				})
				.catch(() => taken.current.delete(standId));
		},
		[stage]
	);

	return { capture, frames };
}
