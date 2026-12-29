// titan-supply: the pure part of the glow of loot (outline.sp): can an aim trace
// end on a prop at all. Included by titan-supply.sp before globals.sp and by
// tests/test-titan-supply.sp. Needs nothing.

#define OUTLINE_PROP_SIZE 512.0 // more than any part of a prop is away from its origin: the Christmas tree is 387 high

/**
 * Whether a player whose eyes are at `eye` can aim at a prop at `pos` from
 * `distance` (x 50 units, as in Util_GetAimTarget). False = no trace needed.
 */
bool Outline_InReach(const float eye[3], const float pos[3], float distance)
{
	float reach = distance * 50.0 + OUTLINE_PROP_SIZE;
	return GetVectorDistance(eye, pos, true) <= reach * reach;
}
