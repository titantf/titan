// titan-cosmetics: is this Prop Hunt? By the map's name, as the legacy plugin did, and by the
// server type, for a map of the mode without the prefix (spooky_ravine_a1, #3735).
// No game natives here: tests/test-titan-cosmetics-mode.sp tests it.

bool CosMode_IsPropHunt(const char[] map, const char[] serverType)
{
	return StrContains(map, "arena_", false) != -1 || StrContains(map, "ph_", false) != -1
		|| StrContains(serverType, "Prop Hunt", false) != -1;
}
