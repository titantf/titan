// TEST DATA: GetPlayerItems answers in Steam's documented format
// (IEconItems_440/GetPlayerItems/v1). Float attributes carry their raw bits
// in "value" and their number in "float_value", as Steam sends them. The
// backpack is made up; each item covers one case the parser must handle.

export const FIXTURE_STEAM_ID = "76561198012345678";

/** Team Spirit: RED and BLU colours. */
export const TEAM_SPIRIT = { blu: 5_801_378, red: 12_073_019 } as const;
/** A Deep Commitment to Purple: one colour for both teams. */
export const DEEP_PURPLE = 8_208_497;

const teamSpirit = [
	{ defindex: 142, float_value: TEAM_SPIRIT.red, value: 1_261_975_611 },
	{ defindex: 261, float_value: TEAM_SPIRIT.blu, value: 1_253_116_740 },
];

export const playerItemsAnswer = {
	result: {
		items: [
			{
				// Team Captain, Team Spirit paint, worn by Soldier and Demoman.
				attributes: teamSpirit,
				defindex: 378,
				equipped: [
					{ class: 3, slot: 7 },
					{ class: 4, slot: 7 },
				],
				flag_cannot_trade: true,
				id: 9_000_000_001,
				inventory: 2_147_483_649,
				level: 10,
				origin: 0,
				original_id: 9_000_000_001,
				quality: 6,
				quantity: 1,
			},
			{
				// A second hat Steam also lists on Soldier's head: the first one wins.
				defindex: 94,
				equipped: [{ class: 3, slot: 7 }],
				id: 9_000_000_002,
				inventory: 2_147_483_650,
				level: 5,
				origin: 0,
				original_id: 9_000_000_002,
				quality: 3,
				quantity: 1,
			},
			{
				// Strange Professional Killstreak Rocket Launcher, sheen 4.
				attributes: [
					{ defindex: 214, value: 1250 },
					{ defindex: 2025, float_value: 3, value: 1_077_936_128 },
					{ defindex: 2014, float_value: 4, value: 1_082_130_432 },
					{ defindex: 2013, float_value: 2003, value: 1_157_259_264 },
				],
				defindex: 205,
				equipped: [{ class: 3, slot: 0 }],
				id: 9_000_000_003,
				inventory: 2_147_483_651,
				level: 1,
				origin: 4,
				original_id: 9_000_000_003,
				quality: 11,
				quantity: 1,
			},
			{
				// Strange Australium Grenade Launcher.
				attributes: [{ defindex: 2027, float_value: 1, value: 1_065_353_216 }],
				defindex: 206,
				equipped: [{ class: 4, slot: 0 }],
				id: 9_000_000_004,
				inventory: 2_147_483_652,
				level: 1,
				origin: 1,
				original_id: 9_000_000_004,
				quality: 11,
				quantity: 1,
			},
			{
				// Unusual Bounty Hat (Burning Flames), A Deep Commitment to Purple, style 1.
				attributes: [
					{ defindex: 134, float_value: 13, value: 1_095_761_920 },
					{ defindex: 142, float_value: DEEP_PURPLE, value: 1_257_930_978 },
				],
				defindex: 332,
				equipped: [{ class: 9, slot: 7 }],
				id: 9_000_000_005,
				inventory: 2_147_483_653,
				level: 10,
				origin: 8,
				original_id: 9_000_000_005,
				quality: 5,
				quantity: 1,
				style: 1,
			},
			{
				// A cosmetic whose style override attribute (542) beats its style field.
				attributes: [{ defindex: 542, float_value: 2, value: 1_073_741_824 }],
				defindex: 30_142,
				equipped: [{ class: 9, slot: 8 }],
				id: 9_000_000_006,
				inventory: 2_147_483_654,
				level: 20,
				origin: 0,
				original_id: 9_000_000_006,
				quality: 6,
				quantity: 1,
				style: 0,
			},
			{
				// Killstreak Minigun with a custom name, padded with spaces.
				attributes: [{ defindex: 2025, float_value: 1, value: 1_065_353_216 }],
				custom_name: "  Sasha's Big Sister  ",
				defindex: 202,
				equipped: [{ class: 6, slot: 0 }],
				id: 9_000_000_007,
				inventory: 2_147_483_655,
				level: 1,
				origin: 0,
				original_id: 9_000_000_007,
				quality: 11,
				quantity: 1,
			},
			{
				// A taunt (slot 11) and an action item (slot 9): not worn, skipped.
				defindex: 463,
				equipped: [
					{ class: 8, slot: 11 },
					{ class: 8, slot: 9 },
				],
				id: 9_000_000_008,
				inventory: 2_147_483_656,
				level: 1,
				origin: 0,
				original_id: 9_000_000_008,
				quality: 6,
				quantity: 1,
			},
			{
				// Spy's sapper in the building slot, and an unknown class number.
				defindex: 735,
				equipped: [
					{ class: 8, slot: 4 },
					{ class: 12, slot: 4 },
				],
				id: 9_000_000_009,
				inventory: 2_147_483_657,
				level: 1,
				origin: 0,
				original_id: 9_000_000_009,
				quality: 6,
				quantity: 1,
			},
			{
				// In the backpack, not equipped.
				defindex: 5021,
				id: 9_000_000_010,
				inventory: 2_147_483_658,
				level: 5,
				origin: 2,
				original_id: 9_000_000_010,
				quality: 6,
				quantity: 1,
			},
			{
				// Malformed: no quality. Skipped without hiding the other items.
				defindex: 30_000,
				equipped: [{ class: 1, slot: 7 }],
				id: 9_000_000_011,
			},
		],
		num_backpack_slots: 3000,
		status: 1,
	},
};

/** A private backpack. */
export const privateAnswer = {
	result: { status: 15, statusDetail: "Private backpack" },
};

/** A Steam id with no Steam account behind it. */
export const unknownSteamIdAnswer = {
	result: { status: 18, statusDetail: "SteamID does not exist" },
};
