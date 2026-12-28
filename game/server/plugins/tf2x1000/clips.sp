// tf2x1000 and tf2x10: the clip of a weapon that just got its stats (titantf/titan#3434). TF2 fills a clip for the stats
// that count at that moment. A new weapon is filled for its item, before the list is on it. One that the player keeps at
// a locker or a respawn is filled with the list's stats already counted, so it must not be multiplied again.
//
// A clip above 255 needs Prop_Data: with Prop_Send SourceMod writes one byte only, as TF2 sends 8 bits of it.
//
//   float was = Clips_Factor(weapon);   before the list's stats
//   Clips_Fit(weapon, was);             after them

static const char CLIPS_STATS[][] = { "clip size penalty", "clip size bonus", "clip size penalty HIDDEN" };
static int clipsStatIds[sizeof(CLIPS_STATS)]; // the attributes' numbers, 0 = not asked yet

/** What the weapon's stats multiply its clip with: its own value of each, else its item's. */
float Clips_Factor(int weapon)
{
	int ids[16];
	float values[16];
	int count = TF2Attrib_GetStaticAttribs(GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"), ids, values);
	if (count > sizeof(ids))
	{
		count = sizeof(ids);
	}

	float factor = 1.0;
	for (int stat = 0; stat < sizeof(CLIPS_STATS); stat++)
	{
		Address attribute = Clips_Stat(weapon, stat);
		if (attribute != Address_Null)
		{
			factor *= TF2Attrib_GetValue(attribute);
			continue;
		}
		int id = Clips_StatId(weapon, stat);
		for (int i = 0; i < count; i++)
		{
			if (id != 0 && ids[i] == id)
			{
				factor *= values[i];
			}
		}
	}
	return factor;
}

/** The stat that the weapon itself got, not its item. */
static Address Clips_Stat(int weapon, int stat)
{
	char name[32];
	strcopy(name, sizeof(name), CLIPS_STATS[stat]);
	return TF2Attrib_GetByName(weapon, name);
}

/** Only an attribute on a weapon tells its number, which the item's are listed by. The weapon does not have it here. */
static int Clips_StatId(int weapon, int stat)
{
	if (clipsStatIds[stat] == 0)
	{
		char name[32];
		strcopy(name, sizeof(name), CLIPS_STATS[stat]);
		TF2Attrib_SetByName(weapon, name, 1.0);
		Address attribute = TF2Attrib_GetByName(weapon, name);
		if (attribute != Address_Null)
		{
			clipsStatIds[stat] = TF2Attrib_GetDefIndex(attribute);
			TF2Attrib_RemoveByName(weapon, name);
		}
	}
	return clipsStatIds[stat];
}

/** Fills the clip for the stats the weapon has now; TF2 filled it for the factor `was`. */
void Clips_Fit(int weapon, float was)
{
	if (!HasEntProp(weapon, Prop_Data, "m_iClip1"))
	{
		return;
	}

	bool changed = false;
	for (int stat = 0; stat < sizeof(CLIPS_STATS) && !changed; stat++)
	{
		changed = Clips_Stat(weapon, stat) != Address_Null;
	}
	int clip = GetEntProp(weapon, Prop_Data, "m_iClip1");
	int fitted = clip;
	Address exact = TF2Attrib_GetByName(weapon, "mod max primary clip override");
	if (changed)
	{
		// A weapon that can overload is loaded while firing
		fitted = TF2Attrib_GetByName(weapon, "can overload") != Address_Null ? 0 : Limits_Clip(clip, was, Clips_Factor(weapon));
	}
	else if (exact != Address_Null)
	{
		fitted = RoundToNearest(TF2Attrib_GetValue(exact));
	}

	if (fitted != clip)
	{
		SetEntProp(weapon, Prop_Data, "m_iClip1", fitted);
		ChangeEdictState(weapon); // Prop_Data does not tell the players
	}
}
