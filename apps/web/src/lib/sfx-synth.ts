// The Web Audio graph behind lib/sfx.ts: one AudioContext made on the first
// sound (inside a user gesture), a soft master gain and compressor, shared
// noise, and the voices every sound is built from (tone, noise, bell, clink,
// flip).

// ---------------------------------------------------------------------------
// Audio graph
// ---------------------------------------------------------------------------

const MASTER_GAIN = 0.35;
/** Exponential ramps cannot reach zero; this is silent enough. */
const SILENT = 0.0001;

let context: AudioContext | null = null;
let masterBus: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let broken = false;

type AudioContextCtor = new () => AudioContext;

export function getAudio(): { ctx: AudioContext; bus: GainNode } | null {
	if (broken || typeof window === "undefined") {
		return null;
	}
	let ctx = context;
	let bus = masterBus;
	if (!(ctx && bus)) {
		const Ctor: AudioContextCtor | undefined =
			window.AudioContext ??
			(window as unknown as { webkitAudioContext?: AudioContextCtor })
				.webkitAudioContext;
		if (!Ctor) {
			return null;
		}
		try {
			ctx = new Ctor();
			const compressor = ctx.createDynamicsCompressor();
			compressor.threshold.value = -18;
			compressor.knee.value = 12;
			compressor.ratio.value = 4;
			compressor.attack.value = 0.003;
			compressor.release.value = 0.2;
			bus = ctx.createGain();
			bus.gain.value = MASTER_GAIN;
			bus.connect(compressor);
			compressor.connect(ctx.destination);
			context = ctx;
			masterBus = bus;
		} catch {
			broken = true;
			return null;
		}
	}
	if (ctx.state === "suspended") {
		ctx.resume().catch(() => undefined);
	}
	return { bus, ctx };
}

function getNoise(ctx: AudioContext): AudioBuffer {
	if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
		return noiseBuffer;
	}
	const length = Math.floor(ctx.sampleRate * 1.5);
	const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
	const data = buffer.getChannelData(0);
	for (let i = 0; i < length; i += 1) {
		data[i] = Math.random() * 2 - 1;
	}
	noiseBuffer = buffer;
	return buffer;
}

/** What every voice needs: where to play, when, and the pitch factor. */
export interface Voice {
	ctx: AudioContext;
	out: AudioNode;
	pitch: number;
	t0: number;
}

interface ToneOptions {
	/** Seconds after the sound starts. */
	at?: number;
	attack?: number;
	/** Time to fade to silence after the attack. */
	decay: number;
	detune?: number;
	/** Start frequency, Hz (before the pitch factor). */
	freq: number;
	gain: number;
	glide?: number;
	/** Optional low-pass for warmth (Hz). */
	lowpass?: number;
	/** Glide to this frequency over `glide` seconds. */
	to?: number;
	type?: OscillatorType;
}

export function tone(v: Voice, o: ToneOptions) {
	const { ctx } = v;
	const start = v.t0 + (o.at ?? 0);
	const attack = o.attack ?? 0.004;
	const end = start + attack + o.decay;
	const osc = ctx.createOscillator();
	osc.type = o.type ?? "sine";
	osc.frequency.setValueAtTime(o.freq * v.pitch, start);
	if (o.to !== undefined) {
		osc.frequency.exponentialRampToValueAtTime(
			o.to * v.pitch,
			start + (o.glide ?? o.decay)
		);
	}
	if (o.detune) {
		osc.detune.value = o.detune;
	}
	const env = ctx.createGain();
	env.gain.setValueAtTime(SILENT, start);
	env.gain.exponentialRampToValueAtTime(o.gain, start + attack);
	env.gain.exponentialRampToValueAtTime(SILENT, end);
	let head: AudioNode = osc;
	if (o.lowpass) {
		const filter = ctx.createBiquadFilter();
		filter.type = "lowpass";
		filter.frequency.value = o.lowpass;
		filter.Q.value = 0.7;
		osc.connect(filter);
		head = filter;
	}
	head.connect(env);
	env.connect(v.out);
	osc.start(start);
	osc.stop(end + 0.03);
}

interface NoiseOptions {
	at?: number;
	attack?: number;
	decay: number;
	filter: BiquadFilterType;
	freq: number;
	gain: number;
	q?: number;
	to?: number;
}

export function noise(v: Voice, o: NoiseOptions) {
	const { ctx } = v;
	const start = v.t0 + (o.at ?? 0);
	const attack = o.attack ?? 0.003;
	const end = start + attack + o.decay;
	const source = ctx.createBufferSource();
	source.buffer = getNoise(ctx);
	const filter = ctx.createBiquadFilter();
	filter.type = o.filter;
	filter.Q.value = o.q ?? 1;
	filter.frequency.setValueAtTime(o.freq * v.pitch, start);
	if (o.to !== undefined) {
		filter.frequency.exponentialRampToValueAtTime(o.to * v.pitch, end);
	}
	const env = ctx.createGain();
	env.gain.setValueAtTime(SILENT, start);
	env.gain.exponentialRampToValueAtTime(o.gain, start + attack);
	env.gain.exponentialRampToValueAtTime(SILENT, end);
	source.connect(filter);
	filter.connect(env);
	env.connect(v.out);
	// A random offset so back-to-back noises do not sound identical.
	source.start(start, Math.random() * 0.4);
	source.stop(end + 0.03);
}

/** A struck bell: a few slightly inharmonic sine partials, upper ones die first. */
export function bell(
	v: Voice,
	freq: number,
	at: number,
	gain: number,
	decay = 0.55
) {
	const partials = [
		[1, 1, 1],
		[2.0, 0.45, 0.6],
		[3.01, 0.22, 0.4],
		[4.17, 0.1, 0.25],
	] as const;
	for (const [ratio, level, length] of partials) {
		tone(v, {
			at,
			attack: 0.002,
			decay: decay * length,
			freq: freq * ratio,
			gain: gain * level,
		});
	}
}

/** A metal coin hitting another: bright inharmonic partials, very short. */
export function clink(v: Voice, at: number, gain: number, base = 2350) {
	const wobble = 1 + (Math.random() - 0.5) * 0.04;
	const f = base * wobble;
	tone(v, { at, attack: 0.001, decay: 0.16, freq: f, gain: gain * 0.6 });
	tone(v, { at, attack: 0.001, decay: 0.11, freq: f * 1.51, gain: gain * 0.4 });
	tone(v, { at, attack: 0.001, decay: 0.06, freq: f * 2.76, gain: gain * 0.2 });
	noise(v, {
		at,
		decay: 0.02,
		filter: "highpass",
		freq: 5000,
		gain: gain * 0.35,
	});
}

/** A light papery "fwip" for a card turning over. */
export function flip(v: Voice, gain = 0.3) {
	noise(v, {
		attack: 0.01,
		decay: 0.08,
		filter: "bandpass",
		freq: 1800,
		gain,
		q: 0.8,
		to: 5200,
	});
}
