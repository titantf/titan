// titan-mvm: the lifts of pl_aquarius and plr_matterhorn, played as Attack on Teufort (#5722, #5765).
//
// At the start of the map, and when a cart comes to a lift, a hidden prop turns the track points of that lift with
// a line of script that writes their network property. Rafmod makes track points without a network slot, to save
// slots, and TF2 does not check for that: the server crashes. So the line is changed before the map's entities
// exist. TF2's own function for the angles does the same and is safe on both kinds.
//
// NavFix_OnMapInit (navfix-doors.sp) calls NavFix_LiftsOnMapInit.

#define NAVFIX_LIFT_UNSAFE "NetProps.SetPropVector(self, `m_angRotation`, NetProps.GetPropVector(caller, `m_angRotation`))"
#define NAVFIX_LIFT_SAFE "self.SetLocalAngles(caller.GetLocalAngles())"

/** Before the map's entities exist: every map with this line gets the safe one. */
void NavFix_LiftsOnMapInit(const char[] map)
{
	char key[64], value[512];
	int changed = 0;
	int entries = EntityLump.Length();
	for (int i = 0; i < entries; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		for (int k = 0; k < entry.Length; k++)
		{
			entry.Get(k, key, sizeof(key), value, sizeof(value));
			if (strncmp(key, "On", 2, false) == 0 && ReplaceString(value, sizeof(value), NAVFIX_LIFT_UNSAFE, NAVFIX_LIFT_SAFE) > 0)
			{
				entry.Update(k, NULL_STRING, value);
				changed++;
			}
		}
		delete entry;
	}
	if (changed > 0)
	{
		LogMessage("titan-mvm: %d outputs of the lifts on %s turn the track in a safe way (#5765)", changed, map);
	}
}
