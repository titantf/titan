// titan-mvm: doors of RED's spawn that ask for a filter the map does not have (#4211, #4571).
//
// Rottenburg, Hellburg and about 45 more maps open these doors with a trigger that asks for a RED filter
// by a name nothing on the map has: "filter_red" where the filter is called "filter_redteam", or there is
// no RED filter at all. TF2 then lets everybody pass: the doors open for robots too, and the nav takes
// them as open to both teams. So robot Spies pick hiding spots inside RED's spawn, which they may not
// enter, and walk against its walls. Such a trigger gets a RED filter of our own, before the map's
// entities exist. Triggers that open no door, and names without "red", stay as the map has them.
//
// titan-mvm.sp calls NavFix_OnMapInit.

#define NAVFIX_RED_FILTER "titan_filter_red"

/** Before the map's entities exist: the doors of RED's spawn are for RED only. */
void NavFix_OnMapInit(const char[] map)
{
	NavFix_GiantsOnMapInit(map);
	NavFix_LiftsOnMapInit(map);
	NavFix_FlagsOnMapInit(map);
	NavFix_HintsOnMapInit(map);
	if (StrContains(map, "mvm_", false) == -1)
	{
		return;
	}
	char name[64];
	int changed = 0;
	int entries = EntityLump.Length();
	for (int i = 0; i < entries; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		int key = entry.FindKey("filtername");
		if (key != -1 && NavFix_OpensDoor(entry))
		{
			entry.Get(key, _, _, name, sizeof(name));
			if (StrContains(name, "red", false) != -1 && !NavFix_HasName(name))
			{
				entry.Update(key, NULL_STRING, NAVFIX_RED_FILTER);
				changed++;
			}
		}
		delete entry;
	}
	if (changed == 0)
	{
		return;
	}
	EntityLumpEntry filter = EntityLump.Get(EntityLump.Append());
	filter.Append("classname", "filter_activator_tfteam");
	filter.Append("targetname", NAVFIX_RED_FILTER);
	filter.Append("Negated", "Allow entities that match criteria");
	filter.Append("TeamNum", "2");
	delete filter;
	LogMessage("titan-mvm: %d door triggers of RED's spawn on %s are for RED only again (#4211, #4571)", changed, map);
}

/** A trigger_multiple with an output that opens something ("door,Open,,0,-1"; newer maps split it with ESC). */
static bool NavFix_OpensDoor(EntityLumpEntry entry)
{
	char key[64], value[256];
	if (entry.GetNextKey("classname", value, sizeof(value)) == -1 || !StrEqual(value, "trigger_multiple", false))
	{
		return false;
	}
	for (int i = 0; i < entry.Length; i++)
	{
		entry.Get(i, key, sizeof(key), value, sizeof(value));
		if (strncmp(key, "On", 2, false) == 0 && (StrContains(value, ",Open,", false) != -1 || StrContains(value, "\x1bOpen\x1b", false) != -1))
		{
			return true;
		}
	}
	return false;
}

/** Whether the map has an entity of this name. */
static bool NavFix_HasName(const char[] name)
{
	char value[64];
	bool found = false;
	int entries = EntityLump.Length();
	for (int i = 0; i < entries && !found; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		found = entry.GetNextKey("targetname", value, sizeof(value)) != -1 && StrEqual(value, name, false);
		delete entry;
	}
	return found;
}
