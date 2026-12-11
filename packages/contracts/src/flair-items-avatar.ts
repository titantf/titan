// Flair items worn on the avatar: hats, frames and backdrops, in catalogue
// order. Art is drawn by the web app (apps/web/src/components/flair).
import type { FlairItem } from "./flair-item";
import { CHRISTMAS_2026, flairItem } from "./flair-item";

export const AVATAR_FLAIR: readonly FlairItem[] = [
	// Hats: sit on top of the round avatar.
	flairItem(
		"hat",
		"hat-party",
		"Party hat",
		"A striped cone with a pompom on top."
	),
	flairItem(
		"hat",
		"hat-crown",
		"Little crown",
		"Three points of gold, slightly crooked."
	),
	flairItem(
		"hat",
		"hat-beanie",
		"Bobble beanie",
		"Knitted, warm, with a bobble."
	),
	flairItem("hat", "hat-cap", "Ball cap", "A plain cap, peak to the side."),
	flairItem(
		"hat",
		"hat-sprout",
		"Sprout",
		"Two small leaves growing out of your head."
	),
	flairItem(
		"hat",
		"hat-halo",
		"Halo",
		"A soft glowing ring that bobs above you.",
		{
			animated: true,
			quality: "Rare",
		}
	),
	flairItem(
		"hat",
		"hat-santa-2026",
		"Santa Hat 2026",
		"The red Christmas cap with a white fur brim. The Christmas 2026 season reward, never sold: everybody wearing one earned it.",
		{
			quality: "Legendary",
			season: CHRISTMAS_2026,
		}
	),
	// The hat rack: more hats in the spirit of the game's hats, our own
	// drawings and names (web components/flair/hats-rack.tsx).
	flairItem(
		"hat",
		"hat-bowler",
		"Bowler",
		"A round black bowler with a red band."
	),
	flairItem(
		"hat",
		"hat-fedora",
		"Fedora",
		"A pinched tan fedora with a feather."
	),
	flairItem(
		"hat",
		"hat-ushanka",
		"Ushanka",
		"Thick fur, ear flaps down, ready for snow."
	),
	flairItem(
		"hat",
		"hat-hard-hat",
		"Hard Hat",
		"Bright yellow. Safety first, building second."
	),
	flairItem(
		"hat",
		"hat-bucket",
		"Bucket Hat",
		"Soft, stitched and good for long waits."
	),
	flairItem(
		"hat",
		"hat-beret",
		"Beret",
		"A red beret worn at a careful angle."
	),
	flairItem(
		"hat",
		"hat-head-mirror",
		"Head Mirror",
		"The doctor will see you now."
	),
	flairItem(
		"hat",
		"hat-pith-helmet",
		"Pith Helmet",
		"Built for long marches in the sun."
	),
	flairItem(
		"hat",
		"hat-field-helmet",
		"Field Helmet",
		"An olive helmet in a scuffed camo coat."
	),
	flairItem(
		"hat",
		"hat-headphones",
		"Headphones",
		"Red cups, loud enough to hear the cart."
	),
	flairItem(
		"hat",
		"hat-cone",
		"Traffic Cone",
		"Found on the road. Now it is yours."
	),
	flairItem(
		"hat",
		"hat-foil-hat",
		"Foil Hat",
		"Folded by hand. They cannot read you now."
	),
	flairItem(
		"hat",
		"hat-toque",
		"Chef's Toque",
		"Tall, white and slightly puffed."
	),
	flairItem("hat", "hat-fez", "Fez", "Red felt with a swinging gold tassel."),
	flairItem(
		"hat",
		"hat-sombrero",
		"Sombrero",
		"A wide straw brim with a stitched band."
	),
	flairItem(
		"hat",
		"hat-cat-ears",
		"Cat Ears",
		"Pointed ears on a plain black band."
	),
	flairItem(
		"hat",
		"hat-stockpot",
		"Stockpot",
		"A kitchen pot, handles and all.",
		{
			quality: "Uncommon",
		}
	),
	flairItem(
		"hat",
		"hat-mortarboard",
		"Mortarboard",
		"For finishing something big.",
		{
			quality: "Uncommon",
		}
	),
	flairItem(
		"hat",
		"hat-witch",
		"Witch Hat",
		"Black, crooked and buckled in orange.",
		{
			quality: "Uncommon",
		}
	),
	flairItem(
		"hat",
		"hat-antlers",
		"Reindeer Antlers",
		"Two branches and a pair of bells.",
		{
			quality: "Uncommon",
		}
	),
	flairItem(
		"hat",
		"hat-top-hat",
		"Top Hat",
		"Very tall, very black, very proper.",
		{
			quality: "Rare",
		}
	),
	flairItem(
		"hat",
		"hat-tricorne",
		"Tricorne",
		"Three corners trimmed in gold.",
		{
			quality: "Rare",
		}
	),
	flairItem(
		"hat",
		"hat-horned-helm",
		"Horned Helm",
		"Steel, bronze and two big horns.",
		{
			quality: "Rare",
		}
	),
	flairItem(
		"hat",
		"hat-bearskin",
		"Bearskin",
		"A towering guard's hat with a red plume.",
		{
			quality: "Rare",
		}
	),
	flairItem(
		"hat",
		"hat-propeller",
		"Propeller Cap",
		"Red and blue panels with a spinning top.",
		{
			animated: true,
			quality: "Rare",
		}
	),
	flairItem(
		"hat",
		"hat-wizard",
		"Wizard Hat",
		"A bent blue cone with stars that blink.",
		{
			animated: true,
			quality: "Epic",
		}
	),

	// Frames: a ring or ornament around the avatar.
	flairItem(
		"frame",
		"frame-ring",
		"Thin ring",
		"One clean line around your avatar."
	),
	flairItem(
		"frame",
		"frame-double",
		"Double ring",
		"Two thin lines with a gap between."
	),
	flairItem(
		"frame",
		"frame-dashed",
		"Dashed ring",
		"A dashed line that turns slowly.",
		{
			animated: true,
		}
	),
	flairItem(
		"frame",
		"frame-ember",
		"Ember ring",
		"A warm ring that glows and fades.",
		{
			animated: true,
		}
	),
	flairItem(
		"frame",
		"frame-laurel",
		"Laurel",
		"Two leafy branches around the bottom."
	),
	flairItem(
		"frame",
		"frame-spectrum",
		"Spectrum ring",
		"The 2026 colours, turning.",
		{
			animated: true,
			quality: "Rare",
		}
	),

	// Backdrops: the background behind an avatar picture that has none of its
	// own (the in-game look). A Steam picture covers it.
	flairItem(
		"backdrop",
		"backdrop-dusk",
		"Dusk",
		"Deep blue rising into violet."
	),
	flairItem("backdrop", "backdrop-mint", "Mint", "A cool green studio light."),
	flairItem("backdrop", "backdrop-ember", "Ember", "A warm glow from below."),
	flairItem(
		"backdrop",
		"backdrop-night",
		"Night sky",
		"Dark blue with a handful of stars."
	),
	flairItem(
		"backdrop",
		"backdrop-blueprint",
		"Blueprint",
		"Fine white lines on drafting blue."
	),
	flairItem(
		"backdrop",
		"backdrop-spectrum",
		"Spectrum",
		"The 2026 colours, turning slowly.",
		{
			animated: true,
			quality: "Rare",
		}
	),
	// War paint backdrops: patterns in the spirit of the game's war paints,
	// our own drawings and names (web flair-warpaints.css).
	flairItem(
		"backdrop",
		"backdrop-woodland",
		"Woodland",
		"Leafy greens, bark brown and shadow."
	),
	flairItem(
		"backdrop",
		"backdrop-dune",
		"Dune",
		"Sand, clay and sun-bleached patches."
	),
	flairItem(
		"backdrop",
		"backdrop-pixel",
		"Pixel Camo",
		"City greys and a cold blue, in squares."
	),
	flairItem(
		"backdrop",
		"backdrop-tiger",
		"Tiger Stripe",
		"Orange to rust with black stripes."
	),
	flairItem(
		"backdrop",
		"backdrop-caution",
		"Caution",
		"Hazard yellow and black, scuffed from use."
	),
	flairItem(
		"backdrop",
		"backdrop-contour",
		"Contour",
		"Map contour lines on deep teal."
	),
	flairItem(
		"backdrop",
		"backdrop-big-cat",
		"Big Cat",
		"Gold fur with broken dark rosettes."
	),
	flairItem(
		"backdrop",
		"backdrop-rivals",
		"Rivals",
		"Red meets blue, split down the middle."
	),
	flairItem(
		"backdrop",
		"backdrop-carbon",
		"Carbon Weave",
		"Woven carbon fibre, a sheen sliding across.",
		{
			animated: true,
			quality: "Uncommon",
		}
	),
	flairItem(
		"backdrop",
		"backdrop-hex",
		"Hex Plate",
		"Steel honeycomb plating, cells lighting in turn.",
		{
			animated: true,
			quality: "Uncommon",
		}
	),
	flairItem(
		"backdrop",
		"backdrop-circuit",
		"Circuitry",
		"A green board, its solder points blinking.",
		{
			animated: true,
			quality: "Uncommon",
		}
	),
	flairItem(
		"backdrop",
		"backdrop-folded-steel",
		"Folded Steel",
		"Flowing light and dark lines in steel.",
		{
			quality: "Rare",
		}
	),
	flairItem(
		"backdrop",
		"backdrop-flames",
		"Flame Job",
		"Flames licking up from below.",
		{
			animated: true,
			quality: "Rare",
		}
	),
];
