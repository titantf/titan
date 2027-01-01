// titan-mvm: a place for robot Snipers that they can not reach (#6764).
//
// A map marks places for Snipers with func_tfbot_hint, and TF2 takes a random point in the box of one. On Spacepost
// the box of one place (x -960 to -784, y 960 to 1152) reaches into a rock: from about y 1100 on a robot hits it with
// its head. About a third of the Snipers sent there walked against the rock until the stuck watch took them away.
// So that place gets the box of another place of the map, in front of the rock: x -1040 to -784, y 960 to 1088.
// A Sniper counts as there from 25 units away, so each point of it can be reached.
//
// NavFix_OnMapInit (navfix-doors.sp) calls NavFix_HintsOnMapInit: TF2 makes the places again in each round, so a
// change of the entity itself would not last.

#define NAVFIX_HINT_MAP "mvm_spacepost_rc1"       // rc1b has the same place and the same rock
#define NAVFIX_HINT_MODEL "*17"                   // 176 by 192 units
#define NAVFIX_HINT_ORIGIN "1427 231.6 -198"
#define NAVFIX_HINT_NEW_MODEL "*44"               // 256 by 128 units
#define NAVFIX_HINT_NEW_ORIGIN "-977.8 1176.3 -192"

/** Before the map's entities exist: the place of the Snipers is in front of the rock. */
void NavFix_HintsOnMapInit(const char[] map)
{
	if (StrContains(map, NAVFIX_HINT_MAP, false) == -1)
	{
		return;
	}
	char class[64], model[16], origin[64];
	int moved = 0;
	int entries = EntityLump.Length();
	for (int i = 0; i < entries; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		int modelKey = entry.FindKey("model");
		int originKey = entry.FindKey("origin");
		if (modelKey != -1 && originKey != -1 && entry.GetNextKey("classname", class, sizeof(class)) != -1
			&& StrEqual(class, "func_tfbot_hint", false))
		{
			entry.Get(modelKey, _, _, model, sizeof(model));
			entry.Get(originKey, _, _, origin, sizeof(origin));
			if (StrEqual(model, NAVFIX_HINT_MODEL) && StrEqual(origin, NAVFIX_HINT_ORIGIN))
			{
				entry.Update(modelKey, NULL_STRING, NAVFIX_HINT_NEW_MODEL);
				entry.Update(originKey, NULL_STRING, NAVFIX_HINT_NEW_ORIGIN);
				moved++;
			}
		}
		delete entry;
	}
	LogMessage("titan-mvm: %d places of Snipers on %s moved out of the rock (#6764)", moved, map);
}
