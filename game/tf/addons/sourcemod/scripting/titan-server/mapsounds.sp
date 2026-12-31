// titan-server: sounds that a map names and players do not have, so they hear nothing. A voice line that the game has only
// as mp3 gets that name (titantf/titan#5371), and a sound that nobody ever shipped gets one of the game
// (titantf/titan#5370). They are changed before the map's entities exist. The list is in mapsounds-pure.sp.

void MapSounds_OnMapInit(const char[] map)
{
	char sound[PLATFORM_MAX_PATH], other[PLATFORM_MAX_PATH], kind[64];
	int changed = 0;
	for (int i = EntityLump.Length() - 1; i >= 0; i--)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		int key = entry.GetNextKey("message", sound, sizeof(sound));
		if (key != -1 && entry.GetNextKey("classname", kind, sizeof(kind)) != -1 && StrEqual(kind, "ambient_generic", false)
			&& (MapSounds_Find(map, sound, other, sizeof(other))
				|| (MapSounds_Voice(sound, other, sizeof(other)) && !MapSounds_Exists(sound) && MapSounds_Exists(other))))
		{
			entry.Update(key, NULL_STRING, other);
			changed++;
		}
		delete entry;
	}
	if (changed > 0)
	{
		LogMessage("Map sounds: %d on %s named a sound that players do not have", changed, map);
	}
}

bool MapSounds_Exists(const char[] sound)
{
	char path[PLATFORM_MAX_PATH];
	FormatEx(path, sizeof(path), "sound/%s", sound);
	return FileExists(path, true);
}
