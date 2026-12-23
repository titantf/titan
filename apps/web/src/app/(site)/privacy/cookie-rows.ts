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
		"hype.state (with a __Secure- prefix on https)",
		"Protects linking a Discord or GitHub account",
		"5 minutes",
	],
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
];
