// titan-mvm: giants and the low ways on Citytower (#4581), 5Gorge (#5095) and Adventure of 30 Wave
// episode 5 (#6325).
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
// Adventure of 30 Wave episode 5 has a doorway of 120 units (#6325). Its Giant Medics have size 1.5, so they are
// 123 units high and stop there. The map's author keeps robots with the bomb out of it with an avoid area, and
// that area now counts for every robot too big for the doorway. The way around is high enough.
//
// NavFix_OnMapInit (navfix-doors.sp) calls NavFix_GiantsOnMapInit, NavFix_OnMapStart (navfix.sp) calls
// NavFix_GiantsOnMapStart.

#define NAVFIX_GIANT_MAP "mvm_citytower"
#define NAVFIX_GIANT_MAP_5GORGE "mvm_5gorge"
#define NAVFIX_GIANT_MAP_30WAVE "mvm_adventure_of_30wave_ep5"
#define NAVFIX_GIANT_OVER 1.5 // the biggest size that fits into the low ways of Citytower and 5Gorge
#define NAVFIX_GIANT_OVER_30WAVE 1.46 // the same for the doorway of Adventure of 30 Wave episode 5
#define NAVFIX_GIANT_TAG "bot_giant"
#define NAVFIX_GIANT_BOMB_TAG "titan_giant_bomb_carrier" // TF2 looks for "bomb_carrier" in it

// The nav areas behind the low doorway and on the low slope of 5Gorge's robot spawn.
static const char NAVFIX_5GORGE_LOW[][] = { "-7400 -5100 -100", "-6125 -4687 -20" };
#define NAVFIX_5GORGE_SHAPE "-6244 4762 112.25" // the trigger whose shape they borrow

#define NAVFIX_30WAVE_DOOR "5262216" // the hammer id of the author's avoid area at the low doorway

static bool g_bNavFixGiantSeen;
static float g_flNavFixGiantOver = NAVFIX_GIANT_OVER;

/** Before the map's entities exist: the author's avoid areas for giants once more, for giants with the bomb. */
void NavFix_GiantsOnMapInit(const char[] map)
{
	if (StrContains(map, NAVFIX_GIANT_MAP_5GORGE, false) != -1)
	{
		NavFix_Giants5Gorge();
		return;
	}
	if (StrContains(map, NAVFIX_GIANT_MAP_30WAVE, false) != -1)
	{
		NavFix_Giants30Wave();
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

/** Adventure of 30 Wave episode 5: the author's avoid area at the low doorway once more, for giants. */
static void NavFix_Giants30Wave()
{
	char model[16], value[64];
	int entries = EntityLump.Length();
	for (int i = 0; i < entries && model[0] == '\0'; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		if (entry.GetNextKey("classname", value, sizeof(value)) != -1 && StrEqual(value, "func_nav_avoid", false)
			&& entry.GetNextKey("hammerid", value, sizeof(value)) != -1 && StrEqual(value, NAVFIX_30WAVE_DOOR))
		{
			entry.GetNextKey("model", model, sizeof(model));
		}
		delete entry;
	}
	if (model[0] != '*')
	{
		LogMessage("titan-mvm: Adventure of 30 Wave episode 5: no avoid area for giants, this version of the map is different (#6325)");
		return;
	}
	// Without the author's name for it: the map picks one of its sets of areas for the bomb by that name.
	EntityLumpEntry avoid = EntityLump.Get(EntityLump.Append());
	avoid.Append("classname", "func_nav_avoid");
	avoid.Append("model", model);
	avoid.Append("team", "3");
	avoid.Append("tags", NAVFIX_GIANT_BOMB_TAG);
	avoid.Append("start_disabled", "0");
	delete avoid;
	LogMessage("titan-mvm: Adventure of 30 Wave episode 5: giants keep out of the low doorway (#6325)");
}

void NavFix_GiantsOnMapStart()
{
	g_bNavFixGiantSeen = false;
	bool wave30 = Mvm_MapContains(NAVFIX_GIANT_MAP_30WAVE);
	g_flNavFixGiantOver = wave30 ? NAVFIX_GIANT_OVER_30WAVE : NAVFIX_GIANT_OVER;
	if (wave30 || Mvm_MapContains(NAVFIX_GIANT_MAP) || Mvm_MapContains(NAVFIX_GIANT_MAP_5GORGE))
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
			|| GetEntPropFloat(client, Prop_Send, "m_flModelScale") <= g_flNavFixGiantOver)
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
			LogMessage("titan-mvm: giants keep out of the low ways of this map (#4581, #5095, #6325)");
		}
	}
	return Plugin_Continue;
}
