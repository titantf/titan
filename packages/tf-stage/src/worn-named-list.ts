// The worn items every merc must draw, by definition index (TF2's own
// number), checked by name in each repo's tests on every class that can
// equip them: the shields, boots, backpacks and banners players reported,
// one backpack cosmetic and one all-class cosmetic.

export const NAMED_WORN: readonly (readonly [
	defindex: number,
	name: string,
])[] = [
	[131, "The Chargin' Targe"],
	[406, "The Splendid Screen"],
	[1099, "The Tide Turner"],
	[1144, "Festive Chargin' Targe"],
	[57, "The Razorback"],
	[231, "Darwin's Danger Shield"],
	[642, "The Cozy Camper"],
	[133, "The Gunboats"],
	[444, "The Mantreads"],
	[405, "Ali Baba's Wee Booties"],
	[608, "The Bootlegger"],
	[129, "The Buff Banner"],
	[226, "The Battalion's Backup"],
	[354, "The Concheror"],
	[1101, "The B.A.S.E. Jumper"],
	[830, "The Bearded Bombardier"],
	[30_305, "The Sub Zero Suit"],
	[938, "The Coffin Kit"],
	[252, "Dr's Dapper Topper"],
];

/** The shields: each must ride the forearm. */
export const NAMED_SHIELDS: readonly number[] = [131, 406, 1099, 1144];
