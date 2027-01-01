// titan-mapfetch: maps on hold (titantf/titan#1453; included by ../titan-mapfetch.sp).
//
// A map on this list does not load on any server: changelevel, changelevel2, map, sm_map,
// sm_setnextmap, sm_votemap, sm_nominate and sm_nextmap refuse it with the reason, and the rotation
// and the votes skip it. Every map start logs the list ("maps on hold: ...").
//
// To hold a map: add a line here ("<map> <why, after 'because'>") and the same map and reason to
// packages/contracts/src/held-maps.ts, which the site's consoles and map pools read. To lift a hold:
// delete both lines. Servers load the new list at their next map change. A test checks that the two
// lists are the same (scripts/game/held-maps.test.ts).
//
// One server may play a map on hold again for a watched trial: configs/titan-map-trial.txt there
// (titan/common/map-trial).

static const char HELD[][] = {
	"mvm_ma_ep7_3_v3 it crashes players' games",
	"workshop_2940990507 it stops some players' games as they enter",
	"mre_highschool_a8d2 it stops some players' games as they enter",
	"" // stays last, so the list can be empty
};

// The line of a map on hold, also for a part of its name that the engine completes; -1 = not held. A Workshop map has
// more names: "workshop/<id>" and "workshop/<map>.ugc<id>" are on hold by their id (workshop_<id> here) and by the map.
int HeldAt(const char[] map)
{
	char name[PLATFORM_MAX_PATH];
	strcopy(name, sizeof(name), map);
	ReplaceString(name, sizeof(name), "maps/", "", false);
	ReplaceString(name, sizeof(name), ".bsp", "", false);
	int cut = StrContains(name, " ("); // "map (group)", as a vote list shows it
	if (cut > 0)
	{
		name[cut] = '\0';
	}
	if (StrContains(name, "workshop/", false) != 0)
	{
		return HeldName(name);
	}
	char own[PLATFORM_MAX_PATH], id[PLATFORM_MAX_PATH];
	strcopy(own, sizeof(own), name[9]);
	cut = StrContains(own, ".ugc", false);
	FormatEx(id, sizeof(id), "workshop_%s", own[cut == -1 ? 0 : cut + 4]);
	int at = HeldName(id);
	if (at == -1 && cut > 0)
	{
		own[cut] = '\0';
		at = HeldName(own);
	}
	return at;
}

static int HeldName(const char[] name)
{
	char held[MAP_LEN];
	// A map on disk under exactly this name is no part of another name: comparing the names is enough. For
	// any other name the engine looks through the whole maps folder, for every line of the list.
	bool exact = MapHasFile(name);
	for (int i = 0; i < sizeof(HELD); i++)
	{
		if (BreakString(HELD[i], held, sizeof(held)) != -1 && (exact ? StrEqual(name, held, false) : SameMap(name, held)) && !Titan_OnMapTrial(held))
		{
			return i;
		}
	}
	return -1;
}

static void HoldText(int at, char[] text, int maxlen)
{
	char held[MAP_LEN];
	int why = BreakString(HELD[at], held, sizeof(held));
	FormatEx(text, maxlen, "This map is on hold because %s", HELD[at][why]);
}

// A command that names a map on hold: say why, and true.
bool RefuseHeld(int client, int argc)
{
	char arg[PLATFORM_MAX_PATH], text[192], by[64];
	for (int i = 1; i <= argc; i++)
	{
		GetCmdArg(i, arg, sizeof(arg));
		int at = HeldAt(arg);
		if (at != -1)
		{
			HoldText(at, text, sizeof(text));
			ReplyToCommand(client, "%s%s", TITAN_TAG_PLAIN, text);
			Who(client, by, sizeof(by));
			LogMessage("map on hold: refused %s (%s)", arg, by);
			return true;
		}
	}
	return false;
}

// changelevel to a map on hold. At the end of a game TF2 asks on every tick, so it gets the next map.
bool HeldChange(int argc)
{
	char map[PLATFORM_MAX_PATH], next[MAP_LEN];
	if (argc < 1)
	{
		return false;
	}
	GetCmdArg(1, map, sizeof(map));
	if (HeldAt(map) == -1)
	{
		return false;
	}
	bool over = GameOver();
	if (over && (g_bLeaving || g_bHeld))
	{
		return true;
	}
	RefuseHeld(0, argc);
	if (over)
	{
		if (g_sNext[0] == '\0' || HeldAt(g_sNext) != -1)
		{
			if (!NextInCycle(g_sCurrent, next, sizeof(next)))
			{
				strcopy(next, sizeof(next), g_sCurrent);
			}
			SetNextMap(next);
		}
		ReleaseChange();
	}
	return true;
}

// sm_nextmap was set to a map on hold: the next map stays what it was.
void HeldNextmap(const char[] map)
{
	char text[192], next[MAP_LEN];
	int at = HeldAt(map);
	HoldText(at, text, sizeof(text));
	PrintToServer("%s%s", TITAN_TAG_PLAIN, text);
	LogMessage("map on hold: %s is not the next map", map);
	if (g_sNext[0] != '\0' && HeldAt(g_sNext) == -1)
	{
		SetNextMap(g_sNext);
	}
	else if (NextInCycle(g_sCurrent, next, sizeof(next)))
	{
		SetNextMap(next);
	}
}

// Every map start: the list in the log, and a map on hold that loaded anyway is left again.
void HeldMapStart()
{
	char held[MAP_LEN], list[512];
	for (int i = 0; i < sizeof(HELD); i++)
	{
		if (BreakString(HELD[i], held, sizeof(held)) != -1)
		{
			Format(list, sizeof(list), "%s%s%s%s", list, list[0] != '\0' ? ", " : "", held,
				Titan_OnMapTrial(held) ? " (on trial here, not held)" : "");
		}
	}
	LogMessage("maps on hold: %s", list[0] != '\0' ? list : "none");
	if (HeldAt(g_sCurrent) != -1 && g_sNext[0] != '\0' && HeldAt(g_sNext) == -1)
	{
		LogError("%s is on hold and loaded anyway: changing to %s", g_sCurrent, g_sNext);
		ServerCommand("changelevel %s", g_sNext);
	}
}
