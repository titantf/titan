// Slender Fortress: what the round asks for on this map (#1732, #3724). SF2 has no
// native for it, so this reads what SF2 itself reads at the start of a round: the map's
// sf2_gamerules, then the names of its info_targets. Needs sdktools.
#if defined _titan_slender_map_included
 #endinput
#endif
#define _titan_slender_map_included

/** `pages`: the pages of a round, 0 for none. True when the map has an exit. */
stock bool TitanSlender_MapGoals(int &pages)
{
	pages = 0;
	bool escape;
	int entity = FindEntityByClassname(-1, "sf2_gamerules");
	if (entity != -1 && HasEntProp(entity, Prop_Data, "sf2_iMaxPages") && HasEntProp(entity, Prop_Data, "sf2_bEscapeToWin"))
	{
		pages = GetEntProp(entity, Prop_Data, "sf2_iMaxPages");
		escape = GetEntProp(entity, Prop_Data, "sf2_bEscapeToWin") != 0;
	}
	char name[64];
	entity = -1;
	while ((entity = FindEntityByClassname(entity, "info_target")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (StrContains(name, "sf2_maxpages_", false) == 0)
		{
			pages = StringToInt(name[13]); // after "sf2_maxpages_"
		}
		else if (StrContains(name, "sf2_logic_escape", false) == 0)
		{
			escape = true;
		}
	}
	return escape;
}
