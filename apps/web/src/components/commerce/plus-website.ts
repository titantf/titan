// The Titan+ website perks of the /plus "Try it" stage: what each one says
// and starts with. The scenes are plus-try-website.tsx.

/** The website perks drawn by plus-try-website.tsx, by their title. */
export type WebsitePerk =
	| "100 emote slots"
	| "Custom banner"
	| "Custom URL"
	| "Titan+ badge";

export interface WebsiteLook {
	/** A map picture of MAP_BANNERS, or the address of any picture. */
	banner: string;
	/** The name after titan.tf/p/. */
	url: string;
}

/** How many emotes a player can add (chat's emoteLimitFor on the server). */
export const EMOTE_SLOTS = { free: 5, plus: 100 } as const;

/** The longest profile address and banner address the settings save. */
export const URL_MAX = 32;
export const BANNER_MAX = 512;

/** TF2 maps to start from: the pictures behind the site's game screens. */
export const MAP_BANNERS = [
	{ label: "2Fort", value: "/hud/tf2/maps/2fort.webp" },
	{ label: "Badlands", value: "/hud/tf2/maps/badlands.webp" },
	{ label: "Mannworks", value: "/hud/tf2/maps/mannworks.webp" },
	{ label: "Upward", value: "/hud/tf2/maps/upward.webp" },
];

export const WEBSITE_START: WebsiteLook = {
	banner: "/hud/tf2/maps/upward.webp",
	url: "pootis",
};

export const WEBSITE_CAPTIONS: Record<WebsitePerk, string> = {
	"100 emote slots":
		"Filled with the emotes players like most. Yours show in chat for everyone, by their name.",
	"Custom banner":
		"Upload any picture or link to one. Without Titan+ your profile shows the Titan headquarters.",
	"Custom URL":
		"The address with your Steam ID keeps working too. Letters and numbers only.",
	"Titan+ badge":
		"The heart stands beside your name on your profile, in chat and on the forums.",
};

const PICTURE_ADDRESS = /^https:\/\/[^\s/]+\.[^\s/]+\/\S+$/i;

/** The picture a banner field shows; null (the default one) until it is whole. */
export const bannerPicture = (banner: string): string | null =>
	MAP_BANNERS.some(({ value }) => value === banner) ||
	PICTURE_ADDRESS.test(banner)
		? banner
		: null;

/** A profile address as the settings take it: letters and numbers. */
export const profileUrlName = (value: string): string =>
	value.replace(/[^a-z0-9]/gi, "").slice(0, URL_MAX);
