/**
 * The three steps of the landing's "Start playing now" block. The block
 * shows only while the server list is open (the API's `servers` switch), so
 * step 02 can send players to the live list.
 */
export const START_STEPS = [
	{
		text: "Sign-in happens on Steam's own website. Steam only gives us your display name, avatar and Steam ID. Joining any server makes an account too.",
		title: "Sign in with Steam",
	},
	{
		text: "Use the live server list, or enter titan into the tag field of the community server browser in Team Fortress 2.",
		title: "Find a server",
	},
	{
		text: "Custom items, sounds and maps download while you connect, once your game allows custom downloads. Titan Desktop can install them ahead of time.",
		title: "Get the custom content",
	},
] as const;
