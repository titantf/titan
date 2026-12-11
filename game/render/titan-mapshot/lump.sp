// titan-mapshot: reads of the map's entity lump (SourceMod 1.12 EntityLump).
// The lump holds every entity as the mapper placed it, also the ones the game
// removes on spawn: point_devshot_camera only lives with -makedevshots.

/** Value of `key` (any case) in `entry`; false and "" when it has none. */
bool Lump_Value(EntityLumpEntry entry, const char[] key, char[] value, int maxlen)
{
	char name[64];
	int count = entry.Length;
	for (int i = 0; i < count; i++)
	{
		entry.Get(i, name, sizeof(name), value, maxlen);
		if (StrEqual(name, key, false))
		{
			return true;
		}
	}
	value[0] = '\0';
	return false;
}

/** A "x y z" value of `entry` (origin, angles); false when missing or malformed. */
bool Lump_Vector(EntityLumpEntry entry, const char[] key, float vec[3])
{
	char text[96];
	if (!Lump_Value(entry, key, text, sizeof(text)))
	{
		return false;
	}
	return Lump_ParseVector(text, vec);
}

/** Parses "x y z" (extra spaces allowed). */
bool Lump_ParseVector(const char[] text, float vec[3])
{
	char parts[6][32];
	int count = ExplodeString(text, " ", parts, sizeof(parts), sizeof(parts[]));
	int found = 0;
	for (int i = 0; i < count && found < 3; i++)
	{
		TrimString(parts[i]);
		if (parts[i][0] != '\0')
		{
			vec[found] = StringToFloat(parts[i]);
			found++;
		}
	}
	return found == 3;
}

/** True when the lump entry has this classname. */
bool Lump_IsClass(EntityLumpEntry entry, const char[] classname)
{
	char value[64];
	return Lump_Value(entry, "classname", value, sizeof(value)) && StrEqual(value, classname, false);
}

/** Copies a vector (spelled out: whole-array assignment of parameters is not portable SourcePawn). */
void Mapshot_CopyVector(const float from[3], float to[3])
{
	to[0] = from[0];
	to[1] = from[1];
	to[2] = from[2];
}
