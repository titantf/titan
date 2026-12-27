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
		text: "You need Team Fortress 2 on a computer; it is free on Steam. Then use the live server list, or enter titan into the tag field of the community server browser in the game.",
		title: "Find a server",
	},
	{
		text: "Custom items, sounds and maps download while you connect, once your game allows custom downloads. Titan Launcher can install them ahead of time.",
		title: "Get the custom content",
	},
] as const;

/** Step 01 for a signed-in player (the landing at /about): already done. */
const SIGNED_IN_STEP = {
	text: "Your Titan account is ready. Steam only gave us your display name, avatar and Steam ID.",
	title: "Signed in with Steam",
} as const;

/** The three steps, with step 01 marked done once signed in. */
export const startSteps = (signedIn: boolean) =>
	signedIn ? [SIGNED_IN_STEP, ...START_STEPS.slice(1)] : [...START_STEPS];
