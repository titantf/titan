// The texts of the text item shop stock (#932), written for Titan. Each row is
// [quality, item name, colour, text]; the text follows the rules of its type
// (@hype/contracts/item-effects) and text-item-stock.test.ts checks every one.
// The row number is part of the legacy id: add new rows at the end, at most
// STOCK_ROWS_MAX per category. The Chat Bubbles are in chat-bubbles.ts.

export type StockQuality =
	"Common" | "Epic" | "Legendary" | "Rare" | "Uncommon";

export type StockRow = readonly [
	quality: StockQuality,
	name: string,
	colour: string,
	text: string,
];

export interface StockCategory {
	rows: readonly StockRow[];
	/** The store item type. */
	type: string;
	/** What wearing it does: `{text}` is the item's text. */
	use: string;
}

/** The order is part of the legacy ids: add new categories at the end. */
export const TEXT_ITEM_STOCK: readonly StockCategory[] = [
	{
		rows: [
			["Common", "Clocked In", "#FFA600", "{name} clocked in at Mann Co."],
			[
				"Common",
				"Snacks and All",
				"#E0DA66",
				"{name} has arrived, snacks and all",
			],
			["Common", "Act Natural", "#C8CBC2", "{name} joined. Act natural"],
			[
				"Uncommon",
				"Wrong Teleporter",
				"#4BDEFF",
				"{name} took the wrong teleporter and ended up here",
			],
			[
				"Uncommon",
				"Hide the Intel",
				"#FF7F50",
				"Hide the intel, {name} is here",
			],
			[
				"Uncommon",
				"Mediocre Job",
				"#3EB489",
				"{name} is here to do a mediocre job",
			],
			[
				"Rare",
				"Rocket Entrance",
				"#FF4040",
				"{name} rocket jumped straight into the server",
			],
			[
				"Rare",
				"The Sentry Beeped",
				"#40E0D0",
				"Somewhere a sentry beeped: {name} has arrived",
			],
			["Epic", "Stop the Cart", "#D32CE6", "Stop the cart, {name} is here"],
			[
				"Legendary",
				"The Ground Shook",
				"#FFD700",
				"The ground shook, the hats trembled: {name} is here",
			],
		],
		type: "Join Message",
		use: 'Everyone reads "{text}" in chat when you join a server, with your name in it.',
	},
	{
		rows: [
			[
				"Common",
				"Good Luck Everyone",
				"#FFFFFF",
				"{name} is on {team} now, good luck everyone",
			],
			[
				"Common",
				"For the Hats",
				"#FFA600",
				"{name} picked {team} for the hats",
			],
			[
				"Common",
				"Unread Contract",
				"#C8CBC2",
				"{name} signed the {team} contract without reading it",
			],
			[
				"Uncommon",
				"Asked for a Hero",
				"#64E765",
				"{team} asked for a hero and got {name}",
			],
			[
				"Uncommon",
				"Coin Flip",
				"#E0DA66",
				"{name} flipped a coin and it said {team}",
			],
			[
				"Uncommon",
				"Lighter Cart",
				"#FF7F50",
				"{name} joined {team}, the cart just got lighter",
			],
			["Rare", "No Refunds", "#FF4040", "{name} is {team} today, no refunds"],
			[
				"Rare",
				"Head Start",
				"#40E0D0",
				"{team} gets {name}, the other team gets a head start",
			],
			[
				"Epic",
				"Bad News",
				"#EF4293",
				"Bad news for whoever is not on {team}: {name} is",
			],
			[
				"Legendary",
				"It Got Personal",
				"#FFD700",
				"{name} put on {team} colours and it got personal",
			],
		],
		type: "Join Team Message",
		use: 'Everyone reads "{text}" in chat when you join a team, with your name and team in it.',
	},
	{
		rows: [
			[
				"Common",
				"Better Snacks",
				"#FFA600",
				"{name} went to find better snacks",
			],
			["Common", "Touching Grass", "#64E765", "{name} left to touch grass"],
			["Common", "Out of Metal", "#C8CBC2", "{name} ran out of metal"],
			[
				"Uncommon",
				"Store Run",
				"#FF7F50",
				"{name} rage quit to the Mann Co. store",
			],
			[
				"Uncommon",
				"Teleporter Home",
				"#4BDEFF",
				"{name} took the teleporter home",
			],
			[
				"Uncommon",
				"Hats Stay",
				"#FF8FB1",
				"{name} disconnected, their hats did not",
			],
			[
				"Rare",
				"Out of Bounds",
				"#E0DA66",
				"{name} was last seen walking out of bounds",
			],
			[
				"Rare",
				"Before the Scoreboard",
				"#FF4040",
				"{name} left before the scoreboard could speak",
			],
			[
				"Epic",
				"Undefeated",
				"#D32CE6",
				"{name} retired undefeated, please do not check",
			],
			[
				"Legendary",
				"A Quiet Life",
				"#FFD700",
				"{name} left the gravel war for a quiet life",
			],
		],
		type: "Leave Message",
		use: 'Everyone reads "{text}" in chat when you leave a server, with your name in it.',
	},
	{
		rows: [
			[
				"Common",
				"One for Today",
				"#FFFFFF",
				"Enjoy it, that was your one for today",
			],
			["Common", "I Was Typing", "#C8CBC2", "I was typing"],
			["Common", "Let You Have It", "#64E765", "Nice shot. I let you have it"],
			[
				"Uncommon",
				"Cat on the Keyboard",
				"#FFA600",
				"My cat was on the keyboard",
			],
			["Uncommon", "On My List", "#FF7F50", "You have been added to my list"],
			["Uncommon", "My Good Hat", "#FF8FB1", "That was my good hat"],
			["Rare", "Behind You", "#8A45EE", "Look behind you. No, really"],
			[
				"Rare",
				"I Will Remember",
				"#40E0D0",
				"I will remember this until I respawn",
			],
			[
				"Epic",
				"Sandwich Break",
				"#E0DA66",
				"Congratulations, you have defeated a person eating a sandwich",
			],
			[
				"Legendary",
				"Lying Down",
				"#FFD700",
				"You did not win. I simply decided to lie down",
			],
		],
		type: "Death Card",
		use: 'The player who kills you reads "{text}" on their screen for 4 seconds.',
	},
	{
		rows: [
			["Common", "Watching", "#FFFFFF", "Watching"],
			["Common", "Judging", "#C8CBC2", "Judging"],
			["Common", "On a Break", "#FFA600", "On a Break"],
			["Uncommon", "Couch Pro", "#64E765", "Couch Pro"],
			["Uncommon", "Popcorn", "#E0DA66", "Popcorn"],
			["Uncommon", "Backseat", "#FF7F50", "Backseat"],
			["Rare", "Big Fan", "#EF4293", "Big Fan"],
			["Rare", "Cheering", "#40E0D0", "Cheering"],
			["Epic", "Sofa Boss", "#D32CE6", "Sofa Boss"],
			["Legendary", "Front Row", "#FFD700", "Front Row"],
		],
		type: "Spectator Tag",
		use: 'Shows "{text}" instead of *SPEC* in front of your name in chat while you spectate.',
	},
	{
		rows: [
			["Common", "Napping", "#FFFFFF", "*NAPPING*"],
			["Common", "Oops", "#FFA600", "*OOPS*"],
			["Common", "Loading", "#C8CBC2", "*LOADING*"],
			["Uncommon", "In Pieces", "#FF4040", "*PIECES*"],
			["Uncommon", "On the Floor", "#E0DA66", "*ON FLOOR*"],
			["Uncommon", "Be Right Back", "#64E765", "*BRB*"],
			["Rare", "Worth It", "#FF7F50", "*WORTH IT*"],
			["Rare", "Flattened", "#40E0D0", "*FLAT*"],
			["Epic", "Haunting", "#8A45EE", "*HAUNTING*"],
			["Legendary", "Legend", "#FFD700", "*LEGEND*"],
		],
		type: "Dead Tag",
		use: 'Shows "{text}" instead of *DEAD* in front of your name in chat while you are dead.',
	},
	{
		rows: [
			["Common", "Professional Target", "#FFFFFF", "Professional Target"],
			["Common", "Here for the Hats", "#FFA600", "Here for the Hats"],
			["Common", "Lost Since Setup", "#C8CBC2", "Lost Since Setup"],
			["Uncommon", "Part-Time Hero", "#64E765", "Part-Time Hero"],
			["Uncommon", "Cart Enthusiast", "#FF7F50", "Cart Enthusiast"],
			["Uncommon", "Dispenser Regular", "#E0DA66", "Dispenser Regular"],
			["Rare", "Emotional Medic Main", "#FF8FB1", "Emotional Medic Main"],
			["Rare", "Certified Door Opener", "#40E0D0", "Certified Door Opener"],
			["Epic", "Walking Crit Magnet", "#D32CE6", "Walking Crit Magnet"],
			["Legendary", "Legend of the Lobby", "#FFD700", "Legend of the Lobby"],
		],
		type: "Hud Title",
		use: 'Teammates who aim at you read "{text}" on their target HUD.',
	},
	{
		rows: [
			["Common", "Chevrons", "#FFFFFF", "»"],
			["Common", "Wave", "#40E0D0", "~"],
			["Common", "Quiet Dot", "#C8CBC2", "•"],
			["Uncommon", "Star", "#E0DA66", "★"],
			["Uncommon", "Heart", "#FF4040", "♥"],
			["Uncommon", "Music Note", "#64E765", "♪"],
			["Rare", "Twin Diamonds", "#4169E1", "♦♦"],
			["Rare", "Arrowhead", "#FF7F50", "➤"],
			["Epic", "Three Stars", "#D32CE6", "★★★"],
			["Legendary", "Crown Jewels", "#FFD700", "♦★♦"],
		],
		type: "Prefix Divider",
		use: 'Puts "{text}" between your name and your message in game chat.',
	},
	{
		rows: [
			["Common", "The Respawn Room", "#FFFFFF", "the Respawn Room"],
			["Common", "Right Behind You", "#C8CBC2", "right behind you"],
			["Common", "A Supply Closet", "#E0DA66", "a Supply Closet"],
			["Uncommon", "Wrong Teleporter", "#4BDEFF", "the Wrong Teleporter Exit"],
			["Uncommon", "The Badlands", "#FFA600", "somewhere in the Badlands"],
			["Uncommon", "Cardboard Box", "#FF7F50", "under a Cardboard Box"],
			["Rare", "Merasmus's Basement", "#3EB489", "Merasmus's Basement"],
			["Rare", "The Far Side of 2Fort", "#40E0D0", "the Far Side of 2Fort"],
			["Epic", "A Mann Co. Crate", "#D32CE6", "a Mann Co. Crate"],
			["Legendary", "The Moon", "#FFD700", "the Moon"],
		],
		type: "Join Location",
		use: 'The line that says you joined a server reads "joined from {text}" instead of your country.',
	},
	{
		rows: [
			["Common", "Much Obliged", "#FFFFFF", "Much obliged!"],
			["Common", "Simply Splendid", "#E0DA66", "Simply splendid!"],
			["Common", "That Will Do", "#C8CBC2", "That will do nicely."],
			["Uncommon", "Group Hug", "#FF7F50", "Group hug after this!"],
			["Uncommon", "Take Notes", "#4BDEFF", "Take notes, everybody."],
			["Uncommon", "Paperwork", "#FFA600", "That goes in my report."],
			["Rare", "Sandwich", "#3EB489", "That deserves a sandwich."],
			["Rare", "Grandmother", "#40E0D0", "My grandmother does it better."],
			["Rare", "Mann Co.", "#FF4040", "For the glory of Mann Co.!"],
			["Epic", "Standing Ovation", "#D32CE6", "Standing ovation, please!"],
			["Legendary", "Australium", "#FFD700", "Worth its weight in Australium!"],
		],
		type: "Voice Line Message",
		use: 'Teammates who hear your voice command read "{text}" in chat.',
	},
];
