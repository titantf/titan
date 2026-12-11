"use client";

/**
 * Web Audio for the Item Designer: decode a chosen file into samples, and
 * play a cut. Nothing here uploads anything: the file stays in the tab.
 */
import { SOURCE_FILE_MAX_BYTES } from "@hype/contracts/workshop-designer";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Envelope } from "@/lib/audio/energy";
import { emptyEnvelope, fillEnvelope } from "@/lib/audio/energy";
import type { Peaks } from "@/lib/audio/peaks";
import {
	analyseChunked,
	CHUNK_SAMPLES,
	isClipped,
	yieldToBrowser,
} from "@/lib/audio/peaks";

type ContextClass = typeof AudioContext;

let shared: AudioContext | null = null;

/** One AudioContext for the page (browsers cap how many a tab may open). */
export function audioContext(): AudioContext | null {
	if (shared) {
		return shared;
	}
	const scope = globalThis as unknown as {
		AudioContext?: ContextClass;
		webkitAudioContext?: ContextClass;
	};
	const Context = scope.AudioContext ?? scope.webkitAudioContext;
	if (!Context) {
		return null;
	}
	shared = new Context();
	return shared;
}

/** A decoded file, ready to cut. */
export interface AudioSource {
	/** The recording has flat tops: it was clipped before it got here. */
	clipped: boolean;
	envelope: Envelope;
	fileName: string;
	peaks: Peaks;
	sampleRate: number;
	/** Mono mix of the file. */
	samples: Float32Array;
}

export type SourceState =
	| { status: "empty" }
	| { fileName: string; status: "reading" }
	| { message: string; status: "error" }
	| { source: AudioSource; status: "ready" };

const MEGABYTE = 1024 * 1024;

/** Decode `bytes` and prepare everything the waveform and the auto cut need. */
export async function decodeSource(
	bytes: ArrayBuffer,
	fileName: string
): Promise<AudioSource> {
	const context = audioContext();
	if (!context) {
		throw new Error("no-web-audio");
	}
	const buffer = await context.decodeAudioData(bytes);
	const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
		buffer.getChannelData(c)
	);
	const { peaks, samples } = await analyseChunked(channels);
	const envelope = emptyEnvelope(samples.length, buffer.sampleRate);
	const hopsPerChunk = Math.ceil(CHUNK_SAMPLES / envelope.hop);
	for (let hop = 0; hop < envelope.energy.length; hop += hopsPerChunk) {
		fillEnvelope(
			envelope,
			samples,
			hop,
			Math.min(envelope.energy.length, hop + hopsPerChunk)
		);
		// biome-ignore lint/performance/noAwaitInLoops: the pause between blocks keeps the page alive
		await yieldToBrowser();
	}
	return {
		clipped: isClipped(samples),
		envelope,
		fileName,
		peaks,
		sampleRate: buffer.sampleRate,
		samples,
	};
}

/** Why a file cannot be used, in plain words (null = try to decode it). */
export function refuseFile(file: { size: number }): string | null {
	if (file.size > SOURCE_FILE_MAX_BYTES) {
		return `That file is larger than ${SOURCE_FILE_MAX_BYTES / MEGABYTE} MB. Use a shorter or smaller file.`;
	}
	if (file.size === 0) {
		return "That file is empty.";
	}
	return null;
}

/** The chosen file: reading, ready, or refused with a message. */
export function useAudioSource() {
	const [state, setState] = useState<SourceState>({ status: "empty" });
	const latest = useRef(0);

	const load = useCallback(async (file: File) => {
		latest.current += 1;
		const run = latest.current;
		const refused = refuseFile(file);
		if (refused) {
			setState({ message: refused, status: "error" });
			return;
		}
		setState({ fileName: file.name, status: "reading" });
		try {
			const source = await decodeSource(await file.arrayBuffer(), file.name);
			if (run !== latest.current) {
				return;
			}
			setState(
				source.samples.length === 0
					? { message: "That file has no sound in it.", status: "error" }
					: { source, status: "ready" }
			);
		} catch (error) {
			if (run !== latest.current) {
				return;
			}
			const noWebAudio = (error as Error).message === "no-web-audio";
			setState({
				message: noWebAudio
					? "This browser cannot cut sounds. Try a current Chrome, Firefox, Edge or Safari."
					: "Your browser could not read that file as sound. Try an MP3, WAV, OGG or M4A file.",
				status: "error",
			});
		}
	}, []);

	const clear = useCallback(() => {
		latest.current += 1;
		setState({ status: "empty" });
	}, []);

	return { clear, load, state };
}

/** Plays one clip at a time, optionally looping. */
export function useClipPlayer() {
	const node = useRef<AudioBufferSourceNode | null>(null);
	const startedAt = useRef(0);
	const length = useRef(0);
	const [playing, setPlaying] = useState(false);

	const stop = useCallback(() => {
		const { current } = node;
		node.current = null;
		if (current) {
			current.onended = null;
			try {
				current.stop();
			} catch {
				// Already stopped.
			}
		}
		setPlaying(false);
	}, []);

	const play = useCallback(
		async (samples: Float32Array, sampleRate: number, loop: boolean) => {
			const context = audioContext();
			if (!context || samples.length === 0) {
				return;
			}
			stop();
			await context.resume();
			const buffer = context.createBuffer(1, samples.length, sampleRate);
			buffer.getChannelData(0).set(samples);
			const source = context.createBufferSource();
			source.buffer = buffer;
			source.loop = loop;
			source.connect(context.destination);
			source.onended = () => {
				if (node.current === source) {
					node.current = null;
					setPlaying(false);
				}
			};
			node.current = source;
			length.current = samples.length / sampleRate;
			startedAt.current = context.currentTime;
			source.start();
			setPlaying(true);
		},
		[stop]
	);

	/** Seconds into the clip right now (wraps while looping), or null when stopped. */
	const position = useCallback((): number | null => {
		const context = audioContext();
		if (!(context && node.current) || length.current === 0) {
			return null;
		}
		const elapsed = context.currentTime - startedAt.current;
		return node.current.loop
			? elapsed % length.current
			: Math.min(elapsed, length.current);
	}, []);

	useEffect(() => stop, [stop]);

	return { play, playing, position, stop };
}
