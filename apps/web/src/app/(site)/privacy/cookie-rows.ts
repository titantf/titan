/** The cookie table of the privacy page: name, what it does, how long it stays. */
export const COOKIE_ROWS: string[][] = [
	[
		"hype.session_token (with a __Secure- prefix on https)",
		"Keeps you signed in",
		"7 days, renewed while you use the site; 2 hours for a sign-in from the in-game menu",
	],
	[
		"hype.dont_remember (with a __Secure- prefix on https)",
		"Stops a sign-in from the in-game menu being extended",
		"2 hours",
	],
	[
		"hype.steam_state (with a __Secure- prefix on https)",
		"Protects the Steam sign-in against forgery",
		"10 minutes, removed after sign-in",
	],
	[
		"hype.steam_back (with a __Secure- prefix on https)",
		"Remembers the page to come back to after the Steam sign-in",
		"1 hour",
	],
	[
		"hype.state (with a __Secure- prefix on https)",
		"Protects linking a Discord or GitHub account",
		"5 minutes",
	],
	["titan-language", "Remembers the language you picked", "1 year"],
	[
		"titan-look",
		"Remembers your accent colour, dark shade and page width",
		"1 year",
	],
	[
		"titan-nav",
		"Remembers the order of the menu and the pages you hid from it",
		"1 year",
	],
	[
		"titan-team",
		"The older form of titan-look; read if your browser still has it",
		"1 year",
	],
	["sidebar_state", "Remembers if the sidebar is open", "7 days"],
	[
		"titan-rail-open",
		"Remembers if you keep the sidebar open, on the site and in the staff console",
		"1 year",
	],
	["titan-rail-width", "Remembers how wide you made the sidebar", "1 year"],
	[
		"titan-chat-list",
		"Remembers how wide you made the channel list on the chat page",
		"1 year",
	],
	[
		"titan-chat-sponsor",
		"Remembers which sponsor lines you closed on the chat page",
		"1 year",
	],
	[
		"titan-menu",
		"Remembers which menu picture the Play page shows you next",
		"Until you close the browser",
	],
	[
		"titan_ingame",
		"Keeps the look of the in-game panel on pages you open from the in-game menu",
		"2 hours",
	],
	[
		"titan_shell",
		"Set by the launcher: shows the site inside it without a second menu and footer",
		"Until you close the launcher",
	],
	[
		"titan_theme",
		"Set by the launcher: shows the site in the launcher's dark or light theme",
		"Until you close the launcher",
	],
];
