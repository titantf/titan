// How much room an unusual effect needs above a figure's head (engine-fit.ts).
// Most stay close to it; the storms, the jellyfish or a candle stand far above
// it, and their top was cut off (#2830).

/** Game unit to metre, the size of the models. */
const UNIT = 0.0254;
/** The least room above the head, in model units. */
const LEAST = 0.32;
/** From the head bone, where a worn hat's effect starts, to the top of the
 * head, where the attachment "head" is. */
const BONE_TO_TOP = 9 * UNIT;

/**
 * How high above its point an effect reaches, in game units and steps of four:
 * the ids of every hat effect that needs more than the least room. The heights
 * are the game's own (scripts/game/unusual-shapes-hat.txt); effect-room.test.ts
 * holds this list against them.
 */
const TALL: Record<number, readonly number[]> = {
	16: [
		9, 10, 11, 18, 19, 32, 35, 36, 55, 59, 60, 62, 63, 64, 65, 66, 70, 71, 73,
		74, 91, 101, 102, 107, 108, 111, 112, 113, 117, 118, 119, 131, 132, 133,
		145, 146, 147, 148, 149, 150, 152, 153, 154, 156, 157, 158, 159, 160, 161,
		167, 168, 185, 229, 230, 231, 244, 257, 258, 259, 260, 266, 277, 279, 280,
		290, 293, 294, 305, 315, 316, 317, 321, 337, 338, 339, 340, 346, 347, 353,
		357, 358, 359, 362, 363, 368, 371, 372, 373, 387, 388, 389, 405, 412, 413,
		414, 415, 416, 417, 437, 439,
	],
	20: [
		7, 13, 14, 56, 57, 67, 68, 69, 72, 88, 126, 127, 162, 164, 165, 166, 177,
		178, 179, 192, 193, 194, 198, 199, 200, 205, 214, 218, 223, 226, 227, 228,
		250, 251, 252, 254, 255, 256, 285, 286, 287, 289, 292, 301, 302, 303, 355,
		356, 381, 382, 383, 384, 393, 394, 395, 402, 407, 408, 409, 418, 424, 425,
		426, 427, 428,
	],
	24: [
		17, 34, 37, 38, 39, 45, 46, 58, 75, 76, 77, 82, 83, 84, 100, 103, 104, 105,
		106, 120, 128, 129, 130, 135, 136, 137, 138, 201, 202, 203, 204, 209, 210,
		211, 215, 243, 253, 318, 319, 320, 336, 399, 400, 403, 404,
	],
	28: [
		28, 30, 33, 40, 78, 79, 80, 87, 89, 90, 216, 217, 312, 313, 314, 322, 323,
		324, 325, 370, 420, 421, 422, 423, 435,
	],
	32: [
		44, 81, 85, 86, 114, 115, 116, 121, 143, 144, 163, 169, 170, 171, 232, 233,
		234, 235, 236, 237, 238, 239, 240, 241, 242, 304, 307, 364, 419,
	],
	36: [43, 267, 268, 281, 282, 283, 306, 308, 401],
	40: [269, 270, 284, 385, 386],
	48: [12, 29, 47],
};

const TOPS = new Map(
	Object.entries(TALL).flatMap(([top, ids]) =>
		ids.map((id) => [id, Number(top)] as const)
	)
);

/** Room above the head for the effect, in model units; 0 without one. */
export function effectRoom(id: number | undefined, onBone = false): number {
	if (id === undefined) {
		return 0;
	}
	const top = (TOPS.get(id) ?? 0) * UNIT;
	return Math.max(LEAST, onBone ? top - BONE_TO_TOP : top);
}
