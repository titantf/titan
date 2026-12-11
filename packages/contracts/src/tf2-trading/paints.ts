// TF2 paint cans. A paint's id is its RED team color as a decimal number,
// the value the game stores in the item's paint attribute. Team paints have a
// second BLU color.

export interface Paint {
	/** BLU color for team paints, as a decimal number. */
	blu?: number;
	id: number;
	name: string;
}

export const PAINTS: readonly Paint[] = [
	{ id: 0x72_9e_42, name: "Indubitably Green" },
	{ id: 0x42_4f_3b, name: "Zepheniah's Greed" },
	{ id: 0x51_38_4a, name: "Noble Hatter's Violet" },
	{ id: 0xd8_be_d8, name: "Color No. 216-190-216" },
	{ id: 0x7d_40_71, name: "A Deep Commitment to Purple" },
	{ id: 0xcf_73_36, name: "Mann Co. Orange" },
	{ id: 0xa5_75_45, name: "Muskelmannbraun" },
	{ id: 0xc5_af_91, name: "Peculiarly Drab Tincture" },
	{ id: 0x69_4d_3a, name: "Radigan Conagher Brown" },
	{ id: 0x7c_6c_57, name: "Ye Olde Rustic Colour" },
	{ id: 0xe7_b5_3b, name: "Australium Gold" },
	{ id: 0x7e_7e_7e, name: "Aged Moustache Grey" },
	{ id: 0xe6_e6_e6, name: "An Extraordinary Abundance of Tinge" },
	{ id: 0x14_14_14, name: "A Distinctive Lack of Hue" },
	{ id: 0xff_69_b4, name: "Pink as Hell" },
	{ id: 0x2f_4f_4f, name: "A Color Similar to Slate" },
	{ id: 0x80_80_00, name: "Drably Olive" },
	{ id: 0x32_cd_32, name: "The Bitter Taste of Defeat and Lime" },
	{ id: 0xf0_e6_8c, name: "The Color of a Gentlemann's Business Pants" },
	{ id: 0xe9_96_7a, name: "Dark Salmon Injustice" },
	{ id: 0x2d_2d_24, name: "After Eight" },
	{ blu: 0x38_42_48, id: 0x48_38_38, name: "Operator's Overalls" },
	{ blu: 0x83_9f_a3, id: 0xa8_9a_8c, name: "Waterlogged Lab Coat" },
	{ blu: 0x18_23_3d, id: 0x3b_1f_23, name: "Balaclavas Are Forever" },
	{ blu: 0x28_39_4d, id: 0x65_47_40, name: "An Air of Debonair" },
	{ blu: 0x25_6d_8d, id: 0x80_30_20, name: "The Value of Teamwork" },
	{ blu: 0xb8_80_35, id: 0xc3_6c_2d, name: "Cream Spirit" },
	{ blu: 0x58_85_a2, id: 0xb8_38_3b, name: "Team Spirit" },
];

const PAINTS_BY_ID = new Map(PAINTS.map((paint) => [paint.id, paint]));

export function paintById(id: number): Paint | undefined {
	return PAINTS_BY_ID.get(id);
}
