// TF2's paint cans, by the name on the can and the colour it leaves (the
// RED side's, for the team paints).

export interface Paint {
	color: number;
	name: string;
}

export const PAINTS: readonly Paint[] = [
	{ color: 0xe6_e6_e6, name: "An Extraordinary Abundance of Tinge" },
	{ color: 0xc5_af_91, name: "Peculiarly Drab Tincture" },
	{ color: 0x7e_7e_7e, name: "Aged Moustache Grey" },
	{ color: 0x14_14_14, name: "A Distinctive Lack of Hue" },
	{ color: 0x2f_4f_4f, name: "A Color Similar to Slate" },
	{ color: 0x69_4d_3a, name: "Radigan Conagher Brown" },
	{ color: 0x7c_6c_57, name: "Ye Olde Rustic Colour" },
	{ color: 0xa5_75_45, name: "Muskelmannbraun" },
	{ color: 0xcf_73_36, name: "Mann Co. Orange" },
	{ color: 0xe7_b5_3b, name: "Australium Gold" },
	{ color: 0xf0_e6_8c, name: "The Color of a Gentlemann's Business Pants" },
	{ color: 0xe9_96_7a, name: "Dark Salmon Injustice" },
	{ color: 0xff_69_b4, name: "Pink as Hell" },
	{ color: 0xd8_be_d8, name: "Color No. 216-190-216" },
	{ color: 0x7d_40_71, name: "A Deep Commitment to Purple" },
	{ color: 0x51_38_4a, name: "Noble Hatter's Violet" },
	{ color: 0xbc_dd_b3, name: "A Mann's Mint" },
	{ color: 0x32_cd_32, name: "The Bitter Taste of Defeat and Lime" },
	{ color: 0x72_9e_42, name: "Indubitably Green" },
	{ color: 0x80_80_00, name: "Drably Olive" },
	{ color: 0x42_4f_3b, name: "Zepheniah's Greed" },
	{ color: 0x2d_2d_24, name: "After Eight" },
	{ color: 0xb8_38_3b, name: "Team Spirit" },
	{ color: 0x80_30_20, name: "The Value of Teamwork" },
	{ color: 0xc3_6c_2d, name: "Cream Spirit" },
	{ color: 0x65_47_40, name: "An Air of Debonair" },
	{ color: 0x3b_1f_23, name: "Balaclavas Are Forever" },
	{ color: 0x48_38_38, name: "Operator's Overalls" },
	{ color: 0xa8_9a_8c, name: "Waterlogged Lab Coat" },
];

/** 0xRRGGBB as a CSS colour. */
export function paintCss(color: number): string {
	return `#${color.toString(16).padStart(6, "0")}`;
}
