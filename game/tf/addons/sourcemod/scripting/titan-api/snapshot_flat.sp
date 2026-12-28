// titan-api: takes sections out of a player's flat values in memory (path ->
// value, g_Flat). Pure, tests/test-titan-api-cache.sp runs it.
// Needs PATH_LEN (globals.sp).

/**
 * Removes the values of every section in `sections` (the names are its keys)
 * from `flat`, in one walk over the keys. There was one walk for each section of
 * an answer: 25 times 3,000 keys in one frame (titantf/titan#2834).
 */
void SnapFlat_Remove(StringMap flat, StringMap sections)
{
	if (sections.Size == 0)
	{
		return;
	}
	char key[PATH_LEN], section[PATH_LEN];
	StringMapSnapshot keys = flat.Snapshot();
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		int dot = FindCharInString(key, '.');
		if (dot > 0)
		{
			strcopy(section, dot + 1, key);
			if (sections.ContainsKey(section))
			{
				flat.Remove(key);
			}
		}
	}
	delete keys;
}
