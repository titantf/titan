"use client";

import { deathRagdollImage } from "@hype/contracts/death-ragdolls";
import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { Button } from "@hype/ui/components/button";
import { RefreshCwIcon } from "lucide-react";
import {
	type RefObject,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";
import { uploadPicture } from "@/lib/media-upload";

import type { PreviewValues } from "./design-preview";
import {
	artColorOf,
	cardNameOf,
	type DesignState,
	designText,
	previewValues,
} from "./designer-state";
import { fontReady, piecePicture } from "./piece-pictures";
import type { SoundHandle } from "./sound-editor";
import { createLastUpload } from "./submit-attempt";
import {
	canvasPng,
	drawThumbnail,
	EDGE,
	type ThumbnailSpec,
	waveBars,
} from "./thumbnail-draw";
import { thumbnailKey } from "./thumbnail-key";

export interface DrawnPictureHandle {
	/**
	 * Draws the picture once more (with the sound's final cut, when there is
	 * one), uploads it and gives back its address; the same picture is sent
	 * only once. Throws a sentence the player can read.
	 */
	upload: (samples?: Float32Array | null) => Promise<string>;
}

/** The picture at `src`, or null without one. */
function loadPicture(
	src: string | null | undefined
): Promise<HTMLImageElement | null> {
	if (!src) {
		return Promise.resolve(null);
	}
	return new Promise((resolve) => {
		const image = new Image();
		if (src.startsWith("https:")) {
			// An upload, from the media address: without this the canvas that
			// shows it could not be sent.
			image.crossOrigin = "anonymous";
		}
		image.onload = () => resolve(image);
		image.onerror = () => resolve(null);
		image.src = src;
	});
}

/** The address of what stands in the middle of the drawing, if anything. */
function middleOf(
	kind: DesignerKind,
	state: DesignState,
	{ look, picture }: Pick<PreviewValues, "look" | "picture">
): string | null {
	if (kind.needs === "picture") {
		return picture || null;
	}
	return kind.needs === "ragdoll"
		? `/${deathRagdollImage(state.look)}`
		: piecePicture(look);
}

/** What a drawing waits for: the site's font, and its picture. */
async function drawReady(spec: ThumbnailSpec) {
	const [picture] = await Promise.all([
		loadPicture(spec.picture),
		document.fonts.ready,
		fontReady(spec.look),
	]);
	return picture;
}

/**
 * The picture could not be loaded and the card says nothing without it. A
 * nameplate or a frame is still drawn, in its colours.
 */
const isMissing = (spec: ThumbnailSpec, picture: unknown): boolean =>
	Boolean(spec.picture) && !picture && spec.kind.needs !== "piece";

/**
 * The card picture a player gets without choosing one: drawn from the item
 * itself and kept in step with it while they design. It is uploaded when the
 * item is submitted (`handle.upload`).
 */
export function DrawnPicture({
	handle,
	hasSound,
	kind,
	sound,
	state,
}: {
	handle: RefObject<DrawnPictureHandle | null>;
	hasSound: boolean;
	kind: DesignerKind;
	sound: RefObject<SoundHandle | null>;
	state: DesignState;
}) {
	const canvas = useRef<HTMLCanvasElement | null>(null);
	const [samples, setSamples] = useState<Float32Array | null>(null);
	const [redraw, setRedraw] = useState(0);
	const [lastPicture] = useState(() => createLastUpload<string>());
	const isSound = kind.needs === "sound";

	const values = previewValues(state, kind);
	const spec: ThumbnailSpec = {
		color: artColorOf(kind, values),
		kind,
		look: values.look,
		name: cardNameOf(state, kind),
		picture: middleOf(kind, state, values),
		quality: state.quality,
		samples,
		text: designText(state, kind),
	};
	const wave = useMemo(() => (samples ? waveBars(samples) : []), [samples]);
	const drawKey = thumbnailKey(spec, wave);
	const specRef = useRef(spec);
	specRef.current = spec;

	// The sound's own waveform: read once the file is loaded, again on request.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `redraw` is the request to read again
	useEffect(() => {
		if (!(isSound && hasSound)) {
			setSamples(null);
			return;
		}
		let live = true;
		const timer = window.setTimeout(() => {
			sound.current
				?.render()
				.then((cut) => {
					if (live) {
						setSamples(cut.samples);
					}
				})
				.catch(() => undefined);
		}, 400);
		return () => {
			live = false;
			window.clearTimeout(timer);
		};
	}, [hasSound, isSound, redraw, sound]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `drawKey` stands for the fields of the spec
	useEffect(() => {
		let live = true;
		drawReady(specRef.current).then((picture) => {
			const el = canvas.current;
			if (live && el) {
				drawThumbnail(
					el,
					specRef.current,
					getComputedStyle(el).fontFamily,
					picture
				);
			}
		});
		return () => {
			live = false;
		};
	}, [drawKey]);

	useImperativeHandle(
		handle,
		() => ({
			upload: async (cutSamples) => {
				const el = canvas.current;
				if (!el) {
					throw new Error("The card picture could not be drawn.");
				}
				const picture = await drawReady(specRef.current);
				if (isMissing(specRef.current, picture)) {
					throw new Error("The card picture could not be drawn.");
				}
				drawThumbnail(
					el,
					{
						...specRef.current,
						samples: cutSamples ?? specRef.current.samples,
					},
					getComputedStyle(el).fontFamily,
					picture
				);
				const png = await canvasPng(el);
				if (!png) {
					throw new Error("The card picture could not be drawn.");
				}
				const file = new File([png], "card-picture.png", {
					type: "image/png",
				});
				return lastPicture.send(
					"card",
					new Uint8Array(await png.arrayBuffer()),
					async () => (await uploadPicture(file)).url
				);
			},
		}),
		[lastPicture]
	);

	return (
		<div className="flex items-center gap-3">
			<canvas
				aria-label={`Card picture drawn from your ${kind.label}`}
				className="aspect-square w-24 shrink-0 rounded-xl bg-card font-display"
				height={EDGE}
				ref={canvas}
				role="img"
				width={EDGE}
			/>
			<div className="grid gap-1.5">
				<p className="text-muted-foreground text-xs">
					Without a picture of your own, the card gets this one, drawn from your
					item and kept in step with it.
				</p>
				{isSound && hasSound ? (
					<div>
						<Button
							onClick={() => setRedraw((n) => n + 1)}
							size="sm"
							type="button"
							variant="ghost"
						>
							<RefreshCwIcon aria-hidden />
							Redraw from the current cut
						</Button>
					</div>
				) : null}
			</div>
		</div>
	);
}
