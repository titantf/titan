// Stills and clips out of a stage. Every frame is drawn at its own scene
// second (a fixed step, never the wall clock), so a slow machine makes a
// video slower to write, never choppier.

import { blankCanvas } from "./canvas";
import { createGifWriter } from "./gif";
import type { WebmVideo } from "./webm";
import { createWebmWriter } from "./webm";

/** What a stage lends an export. */
export interface Recordable {
	canvas: HTMLCanvasElement;
	/** Draws the scene at scene second `t`, at the canvas's size now. */
	drawAt: (t: number) => void;
	/** Draws at this size in pixels until the answered function puts the
	 * stage's own size back. */
	resize: (width: number, height: number) => () => void;
}

export interface ClipOptions {
	/** Frames per second; 30 by default (GIF: 15). */
	fps?: number;
	/** Scene seconds to record, [from, to]. */
	from: number;
	height: number;
	/** Told how far along it is, from 0 to 1. */
	onProgress?: (done: number) => void;
	/** Stops the export; it then rejects with an AbortError. */
	signal?: AbortSignal;
	to: number;
	width: number;
}

export type VideoMethod = "webcodecs" | "mediarecorder";

const GIF_MATTE = "#1b1512";

function even(value: number): number {
	return Math.max(2, Math.round(value / 2) * 2);
}

function frameCount(options: ClipOptions, fps: number): number {
	return Math.max(1, Math.round((options.to - options.from) * fps));
}

function checkAbort(signal?: AbortSignal) {
	if (signal?.aborted) {
		throw new DOMException("Export stopped", "AbortError");
	}
}

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

/** The canvas as a PNG of the scene at second `t`, `width` by `height`. */
export async function exportStill(
	target: Recordable,
	t: number,
	width: number,
	height: number
): Promise<Blob> {
	const restore = target.resize(width, height);
	try {
		target.drawAt(t);
		return await new Promise<Blob>((resolve, reject) => {
			target.canvas.toBlob(
				(blob) => (blob ? resolve(blob) : reject(new Error("No PNG"))),
				"image/png"
			);
		});
	} finally {
		restore();
	}
}

/** The ways this browser can write a video, best first. */
export function videoMethods(): VideoMethod[] {
	const methods: VideoMethod[] = [];
	if (
		typeof VideoEncoder !== "undefined" &&
		typeof VideoFrame !== "undefined"
	) {
		methods.push("webcodecs");
	}
	if (typeof MediaRecorder !== "undefined") {
		methods.push("mediarecorder");
	}
	return methods;
}

const CODECS: readonly [string, WebmVideo["codec"]][] = [
	["vp09.00.10.08", "V_VP9"],
	["vp8", "V_VP8"],
];

/** The best codec this browser encodes at this size: VP9, else VP8. */
async function pickCodec(config: Omit<VideoEncoderConfig, "codec">) {
	const answers = await Promise.all(
		CODECS.map(([codec]) =>
			VideoEncoder.isConfigSupported({ ...config, codec })
		)
	);
	const found = CODECS.find((_, index) => answers[index]?.supported);
	if (!found) {
		throw new Error("This browser cannot encode VP8 or VP9 video");
	}
	return { codec: found[0], track: found[1] };
}

/**
 * Draws every frame of the clip at its own scene second, hands it to `take`
 * and reports progress. Answers how many frames there were. Frames go one
 * after another: all are drawn on the one canvas, so each is taken before
 * the next is drawn.
 */
async function eachFrame(
	target: Recordable,
	options: ClipOptions,
	fps: number,
	take: (index: number) => Promise<void>
): Promise<number> {
	const frames = frameCount(options, fps);
	for (let i = 0; i < frames; i += 1) {
		checkAbort(options.signal);
		target.drawAt(options.from + i / fps);
		// biome-ignore lint/performance/noAwaitInLoops: frames share one canvas, so each is taken before the next is drawn
		await take(i);
		options.onProgress?.((i + 1) / frames);
	}
	return frames;
}

/** Waits until the encoder has at most `most` frames queued. */
function drained(encoder: VideoEncoder, most: number): Promise<void> {
	if (encoder.encodeQueueSize <= most) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const check = () => {
			if (encoder.encodeQueueSize <= most) {
				encoder.removeEventListener("dequeue", check);
				resolve();
			}
		};
		encoder.addEventListener("dequeue", check);
	});
}

/** WebCodecs: each frame encoded with its own timestamp, muxed to WebM. */
async function webcodecsWebm(
	target: Recordable,
	options: ClipOptions,
	fps: number,
	width: number,
	height: number
): Promise<Blob> {
	const config = {
		bitrate: Math.round(width * height * fps * 0.2),
		framerate: fps,
		height,
		latencyMode: "quality" as const,
		width,
	};
	const { codec, track } = await pickCodec(config);
	const writer = createWebmWriter({ codec: track, height, width });
	let failure: unknown = null;
	const encoder = new VideoEncoder({
		error: (error) => {
			failure = error;
		},
		output: (chunk) => {
			const data = new Uint8Array(chunk.byteLength);
			chunk.copyTo(data);
			writer.add(data, chunk.timestamp, chunk.type === "key");
		},
	});
	encoder.configure({ ...config, codec });
	const step = 1_000_000 / fps;
	let frames = 0;
	try {
		frames = await eachFrame(target, options, fps, async (i) => {
			const frame = new VideoFrame(target.canvas, {
				duration: Math.round(step),
				timestamp: Math.round(i * step),
			});
			encoder.encode(frame, { keyFrame: i % fps === 0 });
			frame.close();
			await drained(encoder, 2);
			if (failure) {
				throw failure;
			}
		});
		await encoder.flush();
	} finally {
		if (encoder.state !== "closed") {
			encoder.close();
		}
	}
	if (failure) {
		throw failure;
	}
	return writer.finish(frames / fps);
}

/** MediaRecorder: frames handed over one by one on the frame clock. The
 * browser stamps them as they arrive, so they are paced in real time. */
async function recorderWebm(
	target: Recordable,
	options: ClipOptions,
	fps: number,
	width: number,
	height: number
): Promise<Blob> {
	const type = [
		"video/webm;codecs=vp9",
		"video/webm;codecs=vp8",
		"video/webm",
	].find((candidate) => MediaRecorder.isTypeSupported(candidate));
	if (!type) {
		throw new Error("This browser cannot record WebM video");
	}
	const stream = target.canvas.captureStream(0);
	const [track] = stream.getVideoTracks() as CanvasCaptureMediaStreamTrack[];
	if (!track) {
		throw new Error("The canvas gave no video track");
	}
	const recorder = new MediaRecorder(stream, {
		mimeType: type,
		videoBitsPerSecond: Math.round(width * height * fps * 0.2),
	});
	const parts: Blob[] = [];
	recorder.ondataavailable = (event) => {
		if (event.data.size > 0) {
			parts.push(event.data);
		}
	};
	const stopped = new Promise<void>((resolve) => {
		recorder.onstop = () => resolve();
	});
	recorder.start();
	const started = performance.now();
	try {
		await eachFrame(target, options, fps, (i) => {
			track.requestFrame();
			return wait(started + ((i + 1) * 1000) / fps - performance.now());
		});
	} finally {
		recorder.stop();
		await stopped;
		track.stop();
	}
	return new Blob(parts, { type: "video/webm" });
}

/** A WebM clip of the scene from `from` to `to`. WebCodecs when the browser
 * has it, MediaRecorder otherwise; `method` picks one. */
export async function exportVideo(
	target: Recordable,
	options: ClipOptions,
	method?: VideoMethod
): Promise<Blob> {
	const fps = options.fps ?? 30;
	const width = even(options.width);
	const height = even(options.height);
	const use = method ?? videoMethods()[0];
	if (!use) {
		throw new Error("This browser cannot write video");
	}
	const restore = target.resize(width, height);
	try {
		return use === "webcodecs"
			? await webcodecsWebm(target, options, fps, width, height)
			: await recorderWebm(target, options, fps, width, height);
	} finally {
		restore();
	}
}

/** A looping GIF of the scene from `from` to `to`, 15 frames a second by
 * default. */
export async function exportGif(
	target: Recordable,
	options: ClipOptions
): Promise<Blob> {
	const fps = options.fps ?? 15;
	const width = Math.round(options.width);
	const height = Math.round(options.height);
	const { context } = blankCanvas(width, height);
	if (!context) {
		throw new Error("This browser has no 2D canvas");
	}
	const writer = createGifWriter(width, height, 1 / fps);
	const restore = target.resize(width, height);
	try {
		await eachFrame(target, options, fps, () => {
			// GIF has no soft alpha: a see-through background goes dark.
			context.fillStyle = GIF_MATTE;
			context.fillRect(0, 0, width, height);
			context.drawImage(target.canvas, 0, 0, width, height);
			writer.add(context.getImageData(0, 0, width, height).data);
			// Let the page breathe between frames.
			return wait(0);
		});
	} finally {
		restore();
	}
	return writer.finish();
}
