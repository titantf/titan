// The gold copies of titan-cosmetics' Golden skin (skin_copy.sp), for every plugin that goes
// through what a player wears (titantf/titan#1594). A copy lies over a hat or the held weapon and
// is never gear: it is not upgraded, refunded, counted or given stats.
#if defined _titan_skin_copy_included
 #endinput
#endif
#define _titan_skin_copy_included

#include <sdktools>

/** Golden Wrench: the item a gold copy is made as. The real one is a weapon, never a wearable. */
#define TITAN_SKIN_COPY_ITEM 169

/** `wearable` (any tf_wearable* entity) is a gold copy, not something the player equipped. */
stock bool TitanSkinCopy_Is(int wearable)
{
	return GetEntProp(wearable, Prop_Send, "m_iItemDefinitionIndex") == TITAN_SKIN_COPY_ITEM;
}
