// titan-items: tells the server when a loadout may change by itself (#2024):
// another class, a new life, a new round or a new map. The snapshot says what
// the player's presets wait for (`loadout.moments`); without it nothing is
// sent. The server decides (services/inventory/presets/moments.ts) and the
// changed `loadout` section arrives like after any other change.
//
// Each moment is told as early as it is certain, so the loadout is there when
// the player spawns: a class at the class menu, or at the death when a living
// player picked it for the next life, a life at the death before it,
// a round at the end of the last one, a map when the player's data is in.

/** Seconds between two lives or rounds told of one player (the server takes 12 moments a minute). */
#define MOMENT_SECONDS 6

/** The class last told, 0 = none. */
static int s_ToldClass[MAXPLAYERS + 1];
static int s_NextMoment[MAXPLAYERS + 1];
/** The same for rounds alone: a death just before the end does not hide the new round. */
static int s_NextRound[MAXPLAYERS + 1];
/** Players whose new map was told: a reconnect is not a new map. */
static StringMap s_ToldMap;

void Moments_Init()
{
	s_ToldMap = new StringMap();
	HookEvent("player_changeclass", Event_MomentClass);
	HookEvent("player_spawn", Event_MomentClass);
	HookEvent("player_death", Event_MomentDeath);
	HookEvent("teamplay_round_win", Event_MomentRound, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_MomentRound, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_MomentRound, EventHookMode_PostNoCopy);
	LogMessage("titan-items: any number of presets, by name, a pick per class, shuffles by class, life, round and map");
}

void Moments_OnMapStart()
{
	s_ToldMap.Clear();
}

void Moments_Reset(int client)
{
	s_ToldClass[client] = 0;
	s_NextMoment[client] = 0;
	s_NextRound[client] = 0;
}

/** The plugin was loaded with this player in game: their class is not a new one. */
void Moments_Adopt(int client)
{
	s_ToldClass[client] = view_as<int>(TF2_GetPlayerClass(client));
}

/** How often something of this player changes by itself: "spawn", "round", "map", or false. */
static bool Moments_Wanted(int client, char[] when, int maxlen)
{
	return g_bApi && Items_IsHuman(client) && TitanAPI_GetString(client, "loadout.moments.when", when, maxlen)
		&& when[0] != '\0';
}

static bool Moments_Tell(int client, const char[] when, int classType)
{
	JSONObject p = new JSONObject();
	p.SetString("when", when);
	if (classType > 0)
	{
		p.SetInt("class", classType);
	}
	bool sent = TitanAPI_Emit(client, TITAN_EV_ITEMS_LOADOUT_MOMENT, p, TITAN_EV_ITEMS_LOADOUT_MOMENT_FLAGS);
	delete p;
	return sent;
}

/** The class picked at the class menu, or the one that spawned when the menu told nothing. */
public void Event_MomentClass(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	int classType = event.GetInt("class");
	// A living player who picks a class for the next life still plays the old one: told at the death. A change in
	// the spawn room is a new life at once, so player_spawn tells it.
	if (Items_IsHuman(client) && IsPlayerAlive(client) && view_as<int>(TF2_GetPlayerClass(client)) != classType)
	{
		return;
	}
	Moments_TellClass(client, classType);
}

static void Moments_TellClass(int client, int classType)
{
	bool wanted;
	if (!g_bApi || classType < 1 || classType > 9 || !Items_IsHuman(client) || s_ToldClass[client] == classType
		|| !TitanAPI_GetBool(client, "loadout.moments.class", wanted) || !wanted)
	{
		return;
	}
	if (Moments_Tell(client, "class", classType))
	{
		s_ToldClass[client] = classType;
		TitanAPI_FlushNow(); // the player spawns in a moment
	}
}

/** The class of the next life: the one picked in the menu, else the one now. */
static int Moments_NextClass(int client)
{
	int picked = GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass");
	return picked >= 1 && picked <= 9 ? picked : view_as<int>(TF2_GetPlayerClass(client));
}

/** Tell of a life or a round, not faster than the server takes them. */
static void Moments_TellNext(int client, const char[] when)
{
	int now = GetTime();
	bool round = StrEqual(when, "round");
	if (now < (round ? s_NextRound[client] : s_NextMoment[client]))
	{
		return;
	}
	if (Moments_Tell(client, when, Moments_NextClass(client)))
	{
		s_NextMoment[client] = now + MOMENT_SECONDS;
		if (round)
		{
			s_NextRound[client] = now + MOMENT_SECONDS;
		}
		TitanAPI_RequestFlush();
	}
}

public void Event_MomentDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	char when[8];
	if ((event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) || !Items_IsHuman(client))
	{
		return;
	}
	Moments_TellClass(client, Moments_NextClass(client));
	if (!Moments_Wanted(client, when, sizeof(when)) || !StrEqual(when, "spawn"))
	{
		return;
	}
	Moments_TellNext(client, "spawn");
}

public void Event_MomentRound(Event event, const char[] name, bool dontBroadcast)
{
	char when[8];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Moments_Wanted(client, when, sizeof(when)) && !StrEqual(when, "map"))
		{
			Moments_TellNext(client, "round");
		}
	}
}

/** The player's live data is in: a new map, once per map. */
void Moments_OnPlayerLoaded(int client, bool fromCache)
{
	char when[8], steamId[24];
	if (fromCache || !Moments_Wanted(client, when, sizeof(when))
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)) || s_ToldMap.ContainsKey(steamId))
	{
		return;
	}
	if (Moments_Tell(client, "map", view_as<int>(TF2_GetPlayerClass(client))))
	{
		s_ToldMap.SetValue(steamId, true);
		TitanAPI_RequestFlush();
	}
}

/** Nobody waits for the answer: a change is logged, a refusal is told again at the next spawn. */
void Moments_OnResult(int client, bool applied, JSONObject result)
{
	if (!applied)
	{
		s_ToldClass[client] = 0;
		return;
	}
	if (result == null || !result.HasKey("changed") || !result.GetBool("changed"))
	{
		return;
	}
	char preset[TITAN_PRESET_NAME_LEN];
	result.GetString("name", preset, sizeof(preset));
	LogMessage("Loadout preset: %L now uses \"%s\" (%d), changed by itself", client, preset, result.GetInt("preset"));
}
