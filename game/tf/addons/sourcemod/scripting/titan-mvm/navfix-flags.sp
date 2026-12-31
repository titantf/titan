// titan-mvm: the flags of ctf_crasher, played as Attack on Teufort (#5842).
//
// In the map's own mode the player who takes the barrel becomes a giant: both flags have an output that makes their
// carrier three times as big. Attack on Teufort uses such a flag as the bomb, so the map did the same to each
// robot that took it, and the robot stood in walls and out of the map until its size was set back. So the output
// goes before the map's entities exist. Only where Attack on Teufort is installed: the map's own mode keeps it.
//
// NavFix_OnMapInit (navfix-doors.sp) calls NavFix_FlagsOnMapInit.

/** Before the map's entities exist: a flag no longer changes the size of the one who takes it. */
void NavFix_FlagsOnMapInit(const char[] map)
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "plugins/aot.smx");
	if (StrContains(map, "mvm_", false) != -1 || !FileExists(path))
	{
		return;
	}
	char key[64], value[256];
	int removed = 0;
	int entries = EntityLump.Length();
	for (int i = 0; i < entries; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		if (entry.GetNextKey("classname", value, sizeof(value)) != -1 && StrEqual(value, "item_teamflag", false))
		{
			// From the last one down: Erase moves the later ones.
			for (int k = entry.Length - 1; k >= 0; k--)
			{
				entry.Get(k, key, sizeof(key), value, sizeof(value));
				if (strncmp(key, "OnPickup", 8, false) == 0 && strncmp(value, "!activator", 10, false) == 0
					&& StrContains(value, "SetModelScale", false) != -1)
				{
					entry.Erase(k);
					removed++;
				}
			}
		}
		delete entry;
	}
	if (removed > 0)
	{
		LogMessage("titan-mvm: %d outputs of the flags on %s no longer make a robot bigger (#5842)", removed, map);
	}
}
