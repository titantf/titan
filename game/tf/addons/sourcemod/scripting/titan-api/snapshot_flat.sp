// titan-api: puts an answer into a player's flat values in memory (path ->
// value, g_Flat) and says what it changed. Pure, tests/test-titan-api-cache.sp
// runs it. Needs PATH_LEN and VALUE_LEN (globals.sp).

/** Puts one value of an answer in `flat` and its path in `seen`. True when the value is new or another one. */
bool SnapFlat_Put(StringMap flat, StringMap seen, const char[] path, const char[] value)
{
	char old[VALUE_LEN];
	seen.SetValue(path, true);
	if (flat.GetString(path, old, sizeof(old)) && StrEqual(old, value))
	{
		return false;
	}
	flat.SetString(path, value);
	return true;
}

/**
 * Removes from `flat` what the answer no longer has: the values of every section
 * in `sections` (the names are its keys) that are not in `seen`. One walk over
 * the keys for the whole answer: there was one for each section, 25 times 3,000
 * keys in one frame (titantf/titan#2834). Returns the paths; the caller deletes the list.
 */
ArrayList SnapFlat_RemoveGone(StringMap flat, StringMap sections, StringMap seen)
{
	ArrayList gone = new ArrayList(ByteCountToCells(PATH_LEN));
	if (sections.Size == 0)
	{
		return gone;
	}
	char key[PATH_LEN], section[PATH_LEN];
	StringMapSnapshot keys = flat.Snapshot();
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		if (seen.ContainsKey(key))
		{
			continue;
		}
		int dot = FindCharInString(key, '.');
		if (dot > 0)
		{
			strcopy(section, dot + 1, key);
			if (sections.ContainsKey(section))
			{
				flat.Remove(key);
				gone.PushString(key);
			}
		}
	}
	delete keys;
	return gone;
}