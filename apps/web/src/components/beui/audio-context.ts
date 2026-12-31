// The audio behind the beUI games (https://beui.dev, MIT licence: ./LICENSE),
// with the names of beUI's own file, so its sound code works unchanged. Every
// sound goes through the site's one AudioContext and stays silent while the
// site's sounds are off (lib/sfx-mute.ts).
import { isSfxMuted } from "@/lib/sfx-mute";
import { getAudio } from "@/lib/sfx-synth";

/** The site's master gain (lib/sfx-synth.ts) already makes sounds this soft. */
const SITE_LEVEL = 0.35;

const gains = new WeakMap<BaseAudioContext, Map<string, GainNode>>();

/** The site's context; null on the server, while muted and in a hidden tab. */
export function getAudioContext(): AudioContext | null {
	if (isSfxMuted() || typeof document === "undefined" || document.hidden) {
		return null;
	}
	return getAudio()?.ctx ?? null;
}

/** A player's own level, made once and played through the site's volume. */
export function playerGain(
	ctx: AudioContext,
	key: string,
	level: number
): GainNode {
	const made = gains.get(ctx) ?? new Map<string, GainNode>();
	gains.set(ctx, made);
	const known = made.get(key);
	if (known) {
		return known;
	}
	const gain = ctx.createGain();
	gain.gain.value = level / SITE_LEVEL;
	gain.connect(getAudio()?.bus ?? ctx.destination);
	made.set(key, gain);
	return gain;
}

/** beUI closes its context after the last player; the site keeps its own. */
export const retainAudioContext = () => () => undefined;
