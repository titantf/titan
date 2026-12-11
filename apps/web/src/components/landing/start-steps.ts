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
		text: "Custom items, sounds and maps are opt-in. Nothing downloads on its own when you connect. Install the content pack if you want to see and hear them.",
		title: "Add the content pack, if you like",
	},
] as const;
