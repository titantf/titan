// The translations, one folder a language and one file an area. Only the
// server reads them: a page gets the strings of its viewer's language, and
// English needs none. Never import this in the browser.
import {
	LANGUAGE_CODES,
	REVIEWED_LANGUAGES,
	type SiteLanguage,
} from "@hype/contracts/languages";

import { BIRTHDAY_MESSAGES } from "./english-birthday";
import { HOME_MESSAGES } from "./english-home";
import { INVENTORY_MESSAGES } from "./english-inventory";
import { MARKET_MESSAGES } from "./english-market";
import { NAV_MESSAGES } from "./english-nav";
import { OPTIONS_MESSAGES } from "./english-options";
import { SETTINGS_MESSAGES } from "./english-settings";
import deBirthday from "./messages/de/birthday.json";
import deHome from "./messages/de/home.json";
import deInventory from "./messages/de/inventory.json";
import deMarket from "./messages/de/market.json";
import deNav from "./messages/de/nav.json";
import deOptions from "./messages/de/options.json";
import deSettings from "./messages/de/settings.json";
import plBirthday from "./messages/pl/birthday.json";
import plHome from "./messages/pl/home.json";
import plInventory from "./messages/pl/inventory.json";
import plMarket from "./messages/pl/market.json";
import plNav from "./messages/pl/nav.json";
import plOptions from "./messages/pl/options.json";
import plSettings from "./messages/pl/settings.json";
import type { Messages } from "./translate";

/**
 * A part of the site with its own file: the birthday banner, the home page, the
 * inventory, the market, the menus, the names of the player settings, the settings pages.
 */
export type Area =
	"birthday" | "home" | "inventory" | "market" | "nav" | "options" | "settings";

/** Every English text, by area. */
export const ENGLISH: Readonly<Record<Area, readonly string[]>> = {
	birthday: BIRTHDAY_MESSAGES,
	home: HOME_MESSAGES,
	inventory: INVENTORY_MESSAGES,
	market: MARKET_MESSAGES,
	nav: NAV_MESSAGES,
	options: OPTIONS_MESSAGES,
	settings: SETTINGS_MESSAGES,
};

export type Catalogue = Readonly<Record<Area, Messages>>;

/**
 * German and Polish are drafts a machine wrote. They wait for a native
 * speaker: REVIEWED_LANGUAGES in @hype/contracts/languages keeps them hidden.
 */
export const CATALOGUES: Readonly<
	Record<Exclude<SiteLanguage, "en">, Catalogue>
> = {
	de: {
		birthday: deBirthday,
		home: deHome,
		inventory: deInventory,
		market: deMarket,
		nav: deNav,
		options: deOptions,
		settings: deSettings,
	},
	pl: {
		birthday: plBirthday,
		home: plHome,
		inventory: plInventory,
		market: plMarket,
		nav: plNav,
		options: plOptions,
		settings: plSettings,
	},
};

const NONE: Messages = {};

/** The strings of one area; none for English, which is in the code. */
export const messagesOf = (language: SiteLanguage, area: Area): Messages =>
	language === "en" ? NONE : CATALOGUES[language][area];

/** The English texts a catalogue has no translation for. */
export const missingIn = (catalogue: Catalogue): string[] =>
	(Object.keys(ENGLISH) as Area[]).flatMap((area) =>
		ENGLISH[area].filter((text) => !catalogue[area][text])
	);

/**
 * A language is offered while this much of it is translated, so a few new
 * texts in the code don't take it away. They show in English until then.
 */
const ENOUGH = 0.9;

const isTranslated = (catalogue: Catalogue): boolean => {
	const texts = Object.values(ENGLISH).flat().length;
	return missingIn(catalogue).length <= texts * (1 - ENOUGH);
};

/** The languages players get: English, and the `reviewed` ones that are ready. */
export const offeredOf = (
	reviewed: readonly SiteLanguage[]
): readonly SiteLanguage[] =>
	LANGUAGE_CODES.filter(
		(code) =>
			code === "en" ||
			(reviewed.includes(code) && isTranslated(CATALOGUES[code]))
	);

export const OFFERED_LANGUAGES = offeredOf(REVIEWED_LANGUAGES);
