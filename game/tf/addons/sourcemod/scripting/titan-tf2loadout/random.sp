// titan-tf2loadout: the random loadout event (#212). While it runs, everybody
// of a class plays with the same random weapons, and gets other ones every
// minute. Staff or a map's config switch it (titan_tf2loadout_random,
// !randomloadout). It is off by default and ends with the map.
//
// The weapons are made and put on as those of a TF2 loadout (weapons.sp), so
// they never leave the server either. They take the place of the player's own,
// of their TF2 loadout's and of the weapons they kept from MvM
// (titan-robotweapons asks TitanTf2Loadout_RandomRuns). TF2 gives a player
// their own items once at the start and once at the end of the event, not at
// each change.
// A weapon found in the fight or a Legend's stays with who holds it.
//
// Someone who is dead, taunts, is cloaked, charges, uses an UberCharge or
// carries a building gets the change when that is over. Bots are left out.

/** Seconds without a tick after which the event counts as broken. */
#define RAND_STALE 5.0

ConVar g_cvRandom;

static bool s_bRandOn;
/* The first weapons are out: 10 seconds after the start. */
static bool s_bRandDrawn;
static int s_iRandLeft;
int g_iRandRound;
static float s_flRandTick;
static Handle s_hRandTick;
/* Item numbers (class * TF2L_SLOTS + slot), 0 for none. */
int g_iRandSet[RAND_CLASSES * TF2L_SLOTS];
static int s_iRandNext[RAND_CLASSES * TF2L_SLOTS];

/* TF2 gave them their items in this event: a change needs no new ones. */
bool g_bRandHas[MAXPLAYERS + 1];
/* A change is due for them. */
bool g_bRandWait[MAXPLAYERS + 1];
/* The change chat told them about: round * RAND_CLASSES + class. */
int g_iRandTold[MAXPLAYERS + 1];

void Random_Start()
{
	// Not in the plugin's config file: it is a switch for one map.
	g_cvRandom = CreateConVar("titan_tf2loadout_random", "0",
		"Random loadout event (#212): 1 gives everyone of a class the same random weapons, new ones every minute; ends with the map",
		FCVAR_DONTRECORD, true, 0.0, true, 1.0);
	g_cvRandom.AddChangeHook(Random_OnSwitch);
	RegAdminCmd("sm_randomloadout", Command_RandomLoadout, ADMFLAG_CONFIG, "Random loadout event: sm_randomloadout [on | off | next | info]");
}

/** The weapons of the event are the ones to give now. */
bool Random_Runs()
{
	return s_bRandOn && s_bRandDrawn && GetGameTime() - s_flRandTick <= RAND_STALE;
}

public any Native_IsRandom(Handle plugin, int params)
{
	return Random_Runs();
}

/* --------------------------------- switch --------------------------------- */

public void Random_OnSwitch(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (convar.BoolValue == s_bRandOn)
	{
		return;
	}
	if (s_bRandOn)
	{
		Random_End("switched off");
		return;
	}
	char reason[96];
	if (Random_MayRun(reason, sizeof(reason)))
	{
		Random_Begin();
		return;
	}
	LogMessage("Random loadout event not started: %s", reason);
	convar.BoolValue = false;
}

public Action Command_RandomLoadout(int client, int args)
{
	char what[16], reason[96];
	GetCmdArg(1, what, sizeof(what));
	if (StrEqual(what, "on", false))
	{
		if (s_bRandOn)
		{
			ReplyToCommand(client, "The random loadout event runs already.");
		}
		else if (!Random_MayRun(reason, sizeof(reason)))
		{
			ReplyToCommand(client, "No random loadout event here: %s.", reason);
		}
		else
		{
			g_cvRandom.BoolValue = true;
			LogAction(client, -1, "\"%L\" started the random loadout event", client);
			ReplyToCommand(client, "The random loadout event starts in %d seconds.", s_iRandLeft);
		}
	}
	else if (!s_bRandOn)
	{
		ReplyToCommand(client, "The random loadout event is off. Start it with !randomloadout on.");
	}
	else if (StrEqual(what, "off", false))
	{
		g_cvRandom.BoolValue = false;
		LogAction(client, -1, "\"%L\" ended the random loadout event", client);
		ReplyToCommand(client, "The random loadout event is off. Everyone gets their own weapons back.");
	}
	else if (StrEqual(what, "next", false))
	{
		// One more tick, so chat still names the weapons first.
		if (s_iRandLeft > RAND_NOTICE + 1)
		{
			s_iRandLeft = RAND_NOTICE + 1;
			LogAction(client, -1, "\"%L\" asked for the next random loadouts", client);
		}
		ReplyToCommand(client, "New random weapons in %d seconds.", s_iRandLeft);
	}
	else
	{
		ReplyToCommand(client, "The random loadout event is on. New weapons in %d seconds. Use !randomloadout next or off.", s_iRandLeft);
	}
	return Plugin_Handled;
}

/** Not where the weapons are part of the mode's rules, in matches or in MvM (bans and upgrades there are per weapon). */
static bool Random_MayRun(char[] reason, int maxlen)
{
	if (!g_bAttrib || !g_bEcon)
	{
		strcopy(reason, maxlen, "tf2attributes or tf_econ_data is not loaded");
		return false;
	}
	char mode[64];
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available)
	{
		TitanMode_GetId(mode, sizeof(mode));
	}
	PvpOff off = Tf2L_OffNow();
	if (Titan_IsMvM() || Rand_IsOffMode(mode))
	{
		off = PvpOff_Mode;
	}
	Pvp_Reason(off, reason, maxlen);
	return off != PvpOff_Mode && off != PvpOff_Match;
}

static void Random_Begin()
{
	s_bRandOn = true;
	s_bRandDrawn = false;
	g_iRandRound = 0;
	s_iRandLeft = RAND_NOTICE;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bRandWait[client] = false;
		g_iRandTold[client] = 0;
	}
	for (int i = 0; i < sizeof(g_iRandSet); i++)
	{
		g_iRandSet[i] = 0;
	}
	Random_Clock();
	LogMessage("Random loadout event started");
	Titan_PrintPlainAll("Random loadout event! Everyone of a class gets the same random weapons, and new ones every minute.");
	Random_Draw();
}

/** Everyone gets their own weapons back; the clock runs until the last one has them. */
static void Random_End(const char[] why)
{
	bool drawn = s_bRandDrawn;
	s_bRandOn = false;
	s_bRandDrawn = false;
	g_cvRandom.BoolValue = false;
	Random_Clock();
	LogMessage("Random loadout event ended: %s", why);
	Titan_PrintPlainAll(drawn ? "The random loadout event is over. You get your own weapons back." : "The random loadout event is over.");
	Random_PutBack();
}

/** The mode is known a moment after the map starts, and can change on it. */
void Random_OnMode()
{
	char reason[96];
	if (s_bRandOn && !Random_MayRun(reason, sizeof(reason)))
	{
		Random_End(reason);
	}
}

/** Map end: SourceMod ends the timers itself, and TF2 gives everybody their own items on the next map. */
void Random_Reset()
{
	s_bRandOn = false;
	s_bRandDrawn = false;
	s_hRandTick = null;
	s_flRandTick = 0.0;
	for (int client = 0; client <= MaxClients; client++)
	{
		Random_DropNote(client, true);
		Random_Forget(client);
	}
	g_cvRandom.BoolValue = false;
}

void Random_Forget(int client)
{
	Random_DropNote(client);
	g_bRandHas[client] = false;
	g_bRandWait[client] = false;
	g_iRandTold[client] = 0;
}

/** The plugin is unloaded: own weapons again at once, as nothing runs after this. */
void Random_Stop()
{
	s_bRandOn = false;
	s_bRandDrawn = false;
	g_cvRandom.BoolValue = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bRandHas[client] && Give_Fits(client, Tf2L_OffNow()))
		{
			Random_Regenerate(client);
		}
	}
}

/* ---------------------------------- clock --------------------------------- */

/** One clock for all players. One that stopped is replaced; should it wake up, it sees that and stops. */
static void Random_Clock()
{
	if (s_hRandTick != null && GetGameTime() - s_flRandTick <= RAND_STALE)
	{
		return;
	}
	s_flRandTick = GetGameTime();
	s_hRandTick = CreateTimer(1.0, Random_Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Random_Tick(Handle timer)
{
	if (timer != s_hRandTick)
	{
		return Plugin_Stop;
	}
	s_flRandTick = GetGameTime();
	Random_OnMode();
	if (!s_bRandOn)
	{
		if (Random_PutBack())
		{
			return Plugin_Continue;
		}
		s_hRandTick = null;
		return Plugin_Stop;
	}
	s_iRandLeft--;
	if (s_iRandLeft == RAND_NOTICE)
	{
		Random_Draw();
	}
	else if (s_iRandLeft <= 0)
	{
		Random_Change();
	}
	else if (s_iRandLeft <= RAND_COUNT)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Random_Plays(client))
			{
				Titan_PrintHint(client, "New weapons in %d", s_iRandLeft);
			}
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bRandWait[client])
		{
			Random_Serve(client);
		}
	}
	return Plugin_Continue;
}

/** Called when a player gets their items: the clock stopped with an error, so the event ends. */
void Random_CheckClock()
{
	if (s_bRandOn && GetGameTime() - s_flRandTick > RAND_STALE)
	{
		RequestFrame(Random_OnBroken);
	}
}

public void Random_OnBroken(any data)
{
	if (s_bRandOn && GetGameTime() - s_flRandTick > RAND_STALE)
	{
		LogError("titan-tf2loadout: the clock of the random loadout event stopped");
		Random_End("its clock stopped");
	}
}

/** Pick the next weapons, and say in chat which ones come. */
static void Random_Draw()
{
	for (int classType = 1; classType < RAND_CLASSES; classType++)
	{
		for (int slot = 0; slot < TF2L_SLOTS; slot++)
		{
			int i = classType * TF2L_SLOTS + slot;
			s_iRandNext[i] = Rand_Pick(classType, slot, g_iRandSet[i], GetURandomInt());
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Random_Plays(client))
		{
			continue;
		}
		char names[160];
		for (int slot = 0; slot < TF2L_SLOTS; slot++)
		{
			int defindex = s_iRandNext[view_as<int>(TF2_GetPlayerClass(client)) * TF2L_SLOTS + slot];
			if (defindex != 0 && Random_IsOpen(client, slot))
			{
				Random_AddName(names, sizeof(names), defindex);
			}
		}
		if (names[0] != '\0')
		{
			Titan_PrintPlain(client, "New weapons in %d seconds: %s.", RAND_NOTICE, names);
		}
	}
}

/** The weapons that were announced are the ones to give; Random_Tick gives them. */
static void Random_Change()
{
	g_iRandSet = s_iRandNext;
	s_bRandDrawn = true;
	g_iRandRound++;
	s_iRandLeft = RAND_PERIOD;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bRandWait[client] = Random_Plays(client) && IsPlayerAlive(client);
	}
	char list[512];
	for (int i = 0; i < sizeof(g_iRandSet); i++)
	{
		if (g_iRandSet[i] != 0)
		{
			Format(list, sizeof(list), "%s %d", list, g_iRandSet[i]);
		}
	}
	LogMessage("Random loadouts %d:%s", g_iRandRound, list);
}
