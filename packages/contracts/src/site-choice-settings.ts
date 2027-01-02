/**
 * The website choices that used to be kept in one browser only (issue #668):
 * on the account now, so they follow the player to every device. The website
 * keeps a copy per browser for the first paint and for visitors
 * (apps/web/src/lib/site-choices.ts). Low performance mode is not here: it is
 * about the device.
 *
 * No imports: client code loads this file (zod-free.test.ts).
 */

const choice = <K extends string>(
	key: K,
	label: string,
	fallback: boolean,
	description: string,
	seasonal = false
) => ({
	default: fallback,
	description,
	key,
	label,
	seasonal,
	type: "boolean" as const,
});

export const SITE_CHOICE_SETTINGS = [
	choice(
		"navDock",
		"Menu Beside the Page",
		false,
		"On a wide window the menu stands right beside the page with its labels shown, not at the far left. Full width and Quiet look place the menu themselves."
	),
	choice(
		"quietLook",
		"Quiet Look",
		false,
		"One calm column: a menu of words, your device's own font, thin lines instead of cards, and no side panels."
	),
	choice(
		"siteSnow",
		"Snow",
		true,
		"Falling snow over the site from 1 December to 2 January. Never shown with the quiet look or reduced motion.",
		true
	),
	choice(
		"siteMusic",
		"Holiday Music",
		true,
		"Played softly by the site itself, starting on your first click or tap: carols from 1 December, then Auld Lang Syne from 31 December until 8 January. Off by default with the quiet look or reduced motion.",
		true
	),
	choice(
		"siteSounds",
		"Sounds",
		true,
		"Play sounds when you open crates and buy things. Off by default with the quiet look."
	),
	choice(
		"othersFlair",
		"Show Other Players' Flair",
		true,
		"Off: other players' hats, frames, backdrops, nameplates, name styles, banners, effects and profile themes are not drawn. Yours still show to you."
	),
	choice(
		"skipChestRoll",
		"Skip Chest and Egg Animations",
		false,
		"Show what a chest or a pet egg held at once, without the reel or the hatching."
	),
];

export type SiteChoiceKey = (typeof SITE_CHOICE_SETTINGS)[number]["key"];

export const SITE_CHOICE_KEYS: readonly SiteChoiceKey[] =
	SITE_CHOICE_SETTINGS.map(({ key }) => key);
