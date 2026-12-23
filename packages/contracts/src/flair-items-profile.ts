// Flair items worn on the profile and name: nameplates, effects, banners,
// name styles and the legacy medals, in catalogue order. Art is drawn by the
// web app.
import { type FlairItem, flairItem } from "./flair-item";
import {
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	LEGACY_BADGE_TITAN3,
} from "./flair-legacy";
import {
	LEGEND_BANNER_IDS,
	LEGEND_CREST_BANNER_ID,
	LEGENDS_HUNT_EVENT,
} from "./flair-legends";

const LEGEND_NUMERAL = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;

/** The legend banners: earned in Defeat the 7 Legends only, shown to owners only. */
const LEGEND_BANNERS: readonly FlairItem[] = [
	...LEGEND_BANNER_IDS.map((id, i) =>
		flairItem(
			"banner",
			id,
			`Legend ${LEGEND_NUMERAL[i]}`,
			`For landing a hit on Legend ${LEGEND_NUMERAL[i]} before it fell.`,
			{ event: LEGENDS_HUNT_EVENT, quality: "Rare" }
		)
	),
	flairItem(
		"banner",
		LEGEND_CREST_BANNER_ID,
		"Return of the Legends",
		"The crest, for helping beat all seven legends.",
		{ event: LEGENDS_HUNT_EVENT, quality: "Legendary" }
	),
];

export const PROFILE_FLAIR: readonly FlairItem[] = [
	// Nameplates: a strip behind the name in lists.
	flairItem("nameplate", "plate-slate", "Slate", "A quiet grey strip."),
	flairItem("nameplate", "plate-dusk", "Dusk", "Blue fading into violet."),
	flairItem("nameplate", "plate-mint", "Mint", "A cool green wash."),
	flairItem("nameplate", "plate-grid", "Grid", "Fine lines like graph paper."),
	flairItem(
		"nameplate",
		"plate-scan",
		"Scanline",
		"A light that sweeps across.",
		{
			animated: true,
		}
	),
	flairItem(
		"nameplate",
		"plate-spectrum",
		"Spectrum",
		"The 2026 colours, drifting.",
		{
			animated: true,
			quality: "Rare",
		}
	),

	// Profile effects: an animated overlay on the profile header.
	flairItem(
		"effect",
		"effect-sparkle",
		"Sparkles",
		"Small stars blink over your header.",
		{
			animated: true,
		}
	),
	flairItem("effect", "effect-snow", "Snowfall", "Slow flakes drift down.", {
		animated: true,
	}),
	flairItem(
		"effect",
		"effect-embers",
		"Rising embers",
		"Sparks float up from below.",
		{
			animated: true,
		}
	),
	flairItem(
		"effect",
		"effect-aurora",
		"Aurora",
		"Bands of light wave across the sky.",
		{
			animated: true,
			quality: "Rare",
		}
	),
	// More effects in the spirit of the game's unusual effects, our own
	// drawings and names (web flair-effects.css).
	flairItem(
		"effect",
		"effect-confetti",
		"Confetti",
		"Paper bits in the 2026 colours tumble down.",
		{
			animated: true,
		}
	),
	flairItem(
		"effect",
		"effect-fireflies",
		"Fireflies",
		"Soft green lights wander and blink.",
		{
			animated: true,
		}
	),
	flairItem("effect", "effect-hearts", "Hearts", "Little hearts float up.", {
		animated: true,
	}),
	flairItem(
		"effect",
		"effect-bubbles",
		"Bubbles",
		"Bubbles drift up and wobble.",
		{
			animated: true,
		}
	),
	flairItem(
		"effect",
		"effect-shooting-stars",
		"Shooting stars",
		"Streaks of light cross the sky now and then.",
		{
			animated: true,
			quality: "Uncommon",
		}
	),
	flairItem(
		"effect",
		"effect-storm",
		"Storm",
		"Dark clouds, slanting rain and the odd lightning strike.",
		{
			animated: true,
			quality: "Rare",
		}
	),

	// Banners: presets for the profile header (no uploads).
	flairItem("banner", "banner-dusk", "Dusk", "Deep blue into purple."),
	flairItem("banner", "banner-sea", "Deep sea", "Teal light from far above."),
	flairItem(
		"banner",
		"banner-sunset",
		"Sunset",
		"Orange and pink, low and warm."
	),
	flairItem("banner", "banner-dots", "Dots", "A calm grid of dots."),
	flairItem("banner", "banner-stripes", "Stripes", "Wide diagonal stripes."),
	flairItem(
		"banner",
		"banner-searchlights",
		"Searchlights",
		"Two beams sweeping a night sky.",
		{
			animated: true,
			quality: "Uncommon",
		}
	),
	flairItem(
		"banner",
		"banner-spectrum",
		"Spectrum",
		"The 2026 colours, drifting slowly.",
		{
			animated: true,
			quality: "Rare",
		}
	),
	...LEGEND_BANNERS,

	// Name styles: how the display name is drawn.
	flairItem(
		"nameStyle",
		"name-sunrise",
		"Sunrise",
		"Your name in a warm gradient."
	),
	flairItem(
		"nameStyle",
		"name-glow",
		"Soft glow",
		"A gentle light around your name."
	),
	flairItem(
		"nameStyle",
		"name-display",
		"Display",
		"Your name in the site's headline font."
	),
	flairItem(
		"nameStyle",
		"name-mono",
		"Mono",
		"Your name in the site's code font."
	),
	flairItem(
		"nameStyle",
		"name-shine",
		"Shine",
		"A blue glint runs across your name.",
		{
			animated: true,
			quality: "Uncommon",
		}
	),
	flairItem(
		"nameStyle",
		"name-spectrum",
		"Spectrum",
		"Your name in the 2026 colours, drifting.",
		{
			animated: true,
			quality: "Rare",
		}
	),

	// Medals: legacy medals worn next to the name (./flair-legacy). Never
	// sold: the server reads who holds one from the Titan 2 roster, or from the
	// Titan 3 number.
	flairItem(
		"badge",
		LEGACY_BADGE_TITAN1,
		"Titan 1 medal",
		"Weathered bronze on a red ribbon, for players who came to Titan 2 from the very first Titan, before it kept join dates.",
		{ animated: true, quality: "Titanium" }
	),
	flairItem(
		"badge",
		LEGACY_BADGE_TITAN2,
		"Titan 2 Legacy",
		"Gold on a blue ribbon with the year you joined Titan 2 on its clasp.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"badge",
		LEGACY_BADGE_TITAN3,
		"Titan 3 medal",
		"Platinum and violet on a ribbon with three stripes, for every player of Titan 3.",
		{ animated: true, quality: "Uncommon" }
	),
];
