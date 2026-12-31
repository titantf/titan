// From beUI (https://beui.dev), MIT licence: ./LICENSE. Plays through the
// site's own sound (./audio-context), so it is silent while that is off.
//
// A short, dry click made at runtime: a ball on a peg, a card passing the
// middle of the reel. Several modes that don't fit together make it read as a
// tiny impact instead of a beep, and the burst of noise in front of it stays
// clear on the speaker of a phone.

import { getAudioContext, playerGain } from "./audio-context";

const DURATION = 0.016; // seconds, short enough to stay apart when many follow
const MASTER_GAIN = 0.055;

const MODES = [
	{ decay: 0.0038, frequency: 980, gain: 0.5, phase: 0 },
	{ decay: 0.0024, frequency: 1820, gain: 0.3, phase: 0.65 },
	{ decay: 0.001_15, frequency: 3160, gain: 0.12, phase: 1.3 },
] as const;

// The click belongs to its context and is made again for a new one.
const buffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function buildClick(context: AudioContext): AudioBuffer {
	const { sampleRate } = context;
	const length = Math.ceil(DURATION * sampleRate);
	const buffer = context.createBuffer(1, length, sampleRate);
	const data = buffer.getChannelData(0);
	let peak = 0;
	let previousNoise = 0;
	for (let i = 0; i < length; i += 1) {
		const t = i / sampleRate;
		const attack = Math.min(1, t / 0.000_12);
		const fadeOut = Math.min(1, (DURATION - t) / 0.001);
		let resonance = 0;
		for (const mode of MODES) {
			resonance +=
				Math.sin(2 * Math.PI * mode.frequency * t + mode.phase) *
				Math.exp(-t / mode.decay) *
				mode.gain;
		}
		// The difference of two samples of noise has no low, papery part.
		const noise = Math.random() * 2 - 1;
		const impact = (noise - previousNoise) * Math.exp(-t / 0.000_38) * 0.035;
		previousNoise = noise;
		const sample = (resonance + impact) * attack * fadeOut;
		data[i] = sample;
		peak = Math.max(peak, Math.abs(sample));
	}
	if (peak > 0) {
		for (let i = 0; i < length; i += 1) {
			data[i] = ((data[i] ?? 0) * 0.9) / peak;
		}
	}
	return buffer;
}

export interface TickPlayer {
	/** Below 1 the tick is lower and longer, above 1 higher and shorter. */
	play: (rate?: number) => void;
}

/**
 * Nothing is made until the first `play`. Each player cuts its own tick before
 * the next one, so fast ticks stay dry instead of ringing.
 */
export function createTickPlayer(): TickPlayer {
	let playing: AudioBufferSourceNode | null = null;
	return {
		play(rate = 1) {
			const context = getAudioContext();
			if (!context) {
				return;
			}
			const buffer = buffers.get(context) ?? buildClick(context);
			buffers.set(context, buffer);
			playing?.stop();
			const source = context.createBufferSource();
			source.buffer = buffer;
			source.playbackRate.value = rate;
			source.connect(playerGain(context, "tick", MASTER_GAIN));
			source.onended = () => {
				source.disconnect();
				if (playing === source) {
					playing = null;
				}
			};
			playing = source;
			source.start();
		},
	};
}
