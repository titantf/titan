// titan-consumables: which items a player's state in a Slender Fortress round stops
// (#2742, #2743, #2744, #3261, #3262), and when an item has set the next round. No game natives here: tests/test-titan-consumables-slender.sp tests it.

/** The boss profile of Slender Fortress that Item_DrTrager brings in the next round. */
#define TRAGER_PROFILE "drtrager"

/** What the item is for these rules. */
enum SlenderItem
{
	SlenderItem_Other,      // works for everybody, or has its own rules
	SlenderItem_Place,      // works where its user stands: the area items and Glowing Dust
	SlenderItem_Warp,       // Space Warp: respawns its user
	SlenderItem_Reanimator, // respawns a dead player
	SlenderItem_Size        // Inflatable Head, Hands and Torso
};

enum SlenderStop
{
	SlenderStop_None,
	SlenderStop_Ghost,      // out of the round, but flies about in it
	SlenderStop_Proxy,      // a respawn ends the role
	SlenderStop_Escaped,    // a respawn puts them back at the escape point
	SlenderStop_Caught,     // a respawn only puts them in the waiting area
	SlenderStop_DeathCam,   // the boss has them: a respawn would end the camera and the kill with it
	SlenderStop_Size        // the mode sets every size back to normal in each tick
};

/**
 * Is `value` what the item puts in its setting of the mode: a Special Round (`special`) or Dr. Trager?
 * The mode puts something else there when it takes the setting at the start of the next round.
 */
bool Slender_NextRoundSet(bool special, const char[] value)
{
	return special ? StringToInt(value) == 1 : StrEqual(value, TRAGER_PROFILE, false);
}

/**
 * Would an Escape Ticket only lose the round (#3724)? Without an exit RED wins with the last
 * page alone, and who left as a ghost takes none. `others`: still in the round, not out.
 */
bool Slender_EscapeLoses(bool hasExit, int others)
{
	return !hasExit && others == 0;
}

/** Who is alone with bots cannot leave with an Escape Ticket before this many seconds of the round (#6317). */
#define SLENDER_ALONE_SECONDS 60

/** What an Escape Ticket still waits for. */
enum SlenderAlone
{
	SlenderAlone_No,   // nothing
	SlenderAlone_Time,
	SlenderAlone_Page, // the first one of the round, whoever finds it
	SlenderAlone_Both
};

/**
 * Does an Escape Ticket have to wait (#6317)? Out at the start of each round is a win without a game when there are only
 * bots. `players`: other real ones in the round. `pages`: of the map, 0 when it has none.
 */
SlenderAlone Slender_AloneWaits(int players, float seconds, int pages, bool found)
{
	if (players > 0)
	{
		return SlenderAlone_No;
	}
	bool time = seconds < float(SLENDER_ALONE_SECONDS);
	if (pages > 0 && !found)
	{
		return time ? SlenderAlone_Both : SlenderAlone_Page;
	}
	return time ? SlenderAlone_Time : SlenderAlone_No;
}

/** `inRound`: not eliminated, so also who escaped. */
SlenderStop Slender_Stops(SlenderItem item, bool ghost, bool proxy, bool escaped, bool deathCam, bool inRound)
{
	if (item == SlenderItem_Reanimator)
	{
		return SlenderStop_Caught;
	}
	if (item == SlenderItem_Size)
	{
		return ghost || proxy || escaped || inRound ? SlenderStop_Size : SlenderStop_None;
	}
	if (ghost && item != SlenderItem_Other)
	{
		return SlenderStop_Ghost;
	}
	if (deathCam && item != SlenderItem_Other)
	{
		return SlenderStop_DeathCam;
	}
	if (item != SlenderItem_Warp)
	{
		return SlenderStop_None;
	}
	return proxy ? SlenderStop_Proxy : (escaped ? SlenderStop_Escaped : SlenderStop_None);
}
