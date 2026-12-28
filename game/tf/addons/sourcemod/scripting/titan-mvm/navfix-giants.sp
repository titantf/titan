// titan-mvm: giants and the low tunnel on Citytower (#4581).
//
// The floor of a tunnel on the shortest way to the hatch goes down under a ceiling edge. A robot of size
// 1.5 just fits, a giant stops there. The map's author leads giants another way with two func_nav_avoid for
// robots with the tag "bot_giant". But a robot with the bomb only looks at tags with "bomb_carrier" in
// them, and some missions give their giants no tag. So the two areas also exist for a tag of our own
// with that word, and every robot too big for the tunnel gets both tags. Smaller robots keep their way.
//
// NavFix_OnMapInit (navfix-doors.sp) calls NavFix_GiantsOnMapInit, NavFix_OnMapStart (navfix.sp) calls
// NavFix_GiantsOnMapStart.

#define NAVFIX_GIANT_MAP "mvm_citytower"
#define NAVFIX_GIANT_OVER 1.5 // the biggest size that fits into the tunnel
#define NAVFIX_GIANT_TAG "bot_giant"
#define NAVFIX_GIANT_BOMB_TAG "titan_giant_bomb_carrier" // TF2 looks for "bomb_carrier" in it

static bool g_bNavFixGiantSeen;

/** Before the map's entities exist: the author's avoid areas for giants once more, for giants with the bomb. */
void NavFix_GiantsOnMapInit(const char[] map)
{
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

void NavFix_GiantsOnMapStart()
{
	g_bNavFixGiantSeen = false;
	if (Mvm_MapContains(NAVFIX_GIANT_MAP))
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
			LogMessage("titan-mvm: Citytower: giants keep out of the low tunnel (#4581)");
		}
	}
	return Plugin_Continue;
}
