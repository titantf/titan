// titan-mvm: giants and the low ways on Citytower (#4581) and 5Gorge (#5095).
//
// The floor of a tunnel on the shortest way to the hatch goes down under a ceiling edge. A robot of size
// 1.5 just fits, a giant stops there. The map's author leads giants another way with two func_nav_avoid for
// robots with the tag "bot_giant". But a robot with the bomb only looks at tags with "bomb_carrier" in
// them, and some missions give their giants no tag. So the two areas also exist for a tag of our own
// with that word, and every robot too big for the tunnel gets both tags. Smaller robots keep their way.
//
// 5Gorge has two low side ways out of the robot spawn (#5095): a doorway of 124 units and a slope under a
// ceiling. A robot of size 1.5 just fits there too; the front door is high enough for a giant. The map has no
// avoid areas, so two of our own go there. They borrow the shape of a small trigger the map has.
//
// NavFix_OnMapInit (navfix-doors.sp) calls NavFix_GiantsOnMapInit, NavFix_OnMapStart (navfix.sp) calls
// NavFix_GiantsOnMapStart.

#define NAVFIX_GIANT_MAP "mvm_citytower"
#define NAVFIX_GIANT_MAP_5GORGE "mvm_5gorge"
#define NAVFIX_GIANT_OVER 1.5 // the biggest size that fits into the low ways of both maps
#define NAVFIX_GIANT_TAG "bot_giant"
#define NAVFIX_GIANT_BOMB_TAG "titan_giant_bomb_carrier" // TF2 looks for "bomb_carrier" in it

// The nav areas behind the low doorway and on the low slope of 5Gorge's robot spawn.
static const char NAVFIX_5GORGE_LOW[][] = { "-7400 -5100 -100", "-6125 -4687 -20" };
#define NAVFIX_5GORGE_SHAPE "-6244 4762 112.25" // the trigger whose shape they borrow

static bool g_bNavFixGiantSeen;

/** Before the map's entities exist: the author's avoid areas for giants once more, for giants with the bomb. */
void NavFix_GiantsOnMapInit(const char[] map)
{
	if (StrContains(map, NAVFIX_GIANT_MAP_5GORGE, false) != -1)
	{
		NavFix_Giants5Gorge();
		return;
	}
	if (StrContains(map, NAVFIX_GIANT_MAP, false) == -1)
	{
		return;
	}
	char key[64], value[256];
	int copies = 0;
	int entries = EntityLump.Length();
	for (int i = 0; i < entries; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		if (entry.GetNextKey("classname", value, sizeof(value)) != -1 && StrEqual(value, "func_nav_avoid", false)
			&& entry.GetNextKey("tags", value, sizeof(value)) != -1 && StrEqual(value, NAVFIX_GIANT_TAG, false))
		{
			EntityLumpEntry copy = EntityLump.Get(EntityLump.Append());
			for (int k = 0; k < entry.Length; k++)
			{
				entry.Get(k, key, sizeof(key), value, sizeof(value));
				if (StrEqual(key, "tags", false))
				{
					copy.Append(key, NAVFIX_GIANT_BOMB_TAG);
				}
				else if (!StrEqual(key, "hammerid", false))
				{
					copy.Append(key, value);
				}
			}
			delete copy;
			copies++;
		}
		delete entry;
	}
	LogMessage("titan-mvm: Citytower: %d avoid areas for giants also count with the bomb (#4581)", copies);
}

/** 5Gorge: an avoid area for giants, with or without the bomb, at each low way. */
static void NavFix_Giants5Gorge()
{
	char model[16], value[64];
	int entries = EntityLump.Length();
	for (int i = 0; i < entries && model[0] == '\0'; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		// 24 by 12 units and 384 high, around its own middle.
		if (entry.GetNextKey("classname", value, sizeof(value)) != -1 && StrEqual(value, "trigger_push", false)
			&& entry.GetNextKey("origin", value, sizeof(value)) != -1 && StrEqual(value, NAVFIX_5GORGE_SHAPE))
		{
			entry.GetNextKey("model", model, sizeof(model));
		}
		delete entry;
	}
	if (model[0] != '*')
	{
		LogMessage("titan-mvm: 5Gorge: no avoid areas for giants, this version of the map is different (#5095)");
		return;
	}
	for (int i = 0; i < sizeof(NAVFIX_5GORGE_LOW); i++)
	{
		EntityLumpEntry avoid = EntityLump.Get(EntityLump.Append());
		avoid.Append("classname", "func_nav_avoid");
		avoid.Append("model", model);
		avoid.Append("origin", NAVFIX_5GORGE_LOW[i]);
		avoid.Append("team", "3");
		avoid.Append("tags", NAVFIX_GIANT_BOMB_TAG);
		avoid.Append("start_disabled", "0");
		delete avoid;
	}
	LogMessage("titan-mvm: 5Gorge: %d avoid areas for giants at the low ways out of the spawn (#5095)", sizeof(NAVFIX_5GORGE_LOW));
}

void NavFix_GiantsOnMapStart()
{
	g_bNavFixGiantSeen = false;
	if (Mvm_MapContains(NAVFIX_GIANT_MAP) || Mvm_MapContains(NAVFIX_GIANT_MAP_5GORGE))
	{
		CreateTimer(1.0, Timer_NavFixGiants, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** The size of a robot is only known some time after its spawn, and a charged one grows, so this looks again. */
public Action Timer_NavFixGiants(Handle timer)
{
	char cmd[384], reply[32];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || !Walls_IsRobot(client)
			|| GetEntPropFloat(client, Prop_Send, "m_flModelScale") <= NAVFIX_GIANT_OVER)
		{
			continue;
		}
		// "tsn 1": the robot had no tags yet, "tsn 0": it has them.
		FormatEx(cmd, sizeof(cmd),
			"local r = EntIndexToHScript(%d), n = r.HasBotTag(\"%s\") ? 0 : 1\nif (n) {\nr.AddBotTag(\"%s\")\nr.AddBotTag(\"%s\")\n}\nself.KeyValueFromString(\"targetname\", \"tsn \" + n)",
			client, NAVFIX_GIANT_BOMB_TAG, NAVFIX_GIANT_TAG, NAVFIX_GIANT_BOMB_TAG);
		if (TitanSpots_PathAsk(cmd, reply, sizeof(reply)) && StrEqual(reply, "tsn 1") && !g_bNavFixGiantSeen)
		{
			g_bNavFixGiantSeen = true;
			LogMessage("titan-mvm: giants keep out of the low ways of this map (#4581, #5095)");
		}
	}
	return Plugin_Continue;
}
