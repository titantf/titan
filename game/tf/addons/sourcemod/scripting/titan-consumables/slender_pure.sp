// titan-consumables: which items a player's state in a Slender Fortress round stops
// (#2742, #2743, #2744). No natives here: tests/test-titan-consumables-slender.sp tests it.

/** What the item is for these rules. */
enum SlenderItem
{
	SlenderItem_Other,      // works for everybody, or has its own rules
	SlenderItem_Place,      // works where its user stands: the area items and Glowing Dust
	SlenderItem_Warp,       // Space Warp: respawns its user
	SlenderItem_Reanimator  // respawns a dead player
};

enum SlenderStop
{
	SlenderStop_None,
	SlenderStop_Ghost,      // out of the round, but flies about in it
	SlenderStop_Proxy,      // a respawn ends the role
	SlenderStop_Escaped,    // a respawn puts them back at the escape point
	SlenderStop_Caught      // a respawn only puts them in the waiting area
};

SlenderStop Slender_Stops(SlenderItem item, bool ghost, bool proxy, bool escaped)
{
	if (item == SlenderItem_Reanimator)
	{
		return SlenderStop_Caught;
	}
	if (ghost && item != SlenderItem_Other)
	{
		return SlenderStop_Ghost;
	}
	if (item != SlenderItem_Warp)
	{
		return SlenderStop_None;
	}
	return proxy ? SlenderStop_Proxy : (escaped ? SlenderStop_Escaped : SlenderStop_None);
}
