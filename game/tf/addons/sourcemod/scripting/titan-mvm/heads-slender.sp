// titan-mvm: the heads of Slender Fortress bosses (#4593). Two ways, by the kind of map:
//   - normal maps: everybody who got out or was still there when RED won the round may get the head of
//     one of its bosses, straight into the Titan inventory: who got out is nowhere near the boss.
//   - boxing maps: the first time a boss goes down in a round it may leave its head on the ground, a small
//     figure of the model it wears. heads.sp gives it to the first player of the round who walks over it.
//
// Only players who were in the round when its boss came out, and only when enough of them were real. Nobody
// gets one who is AFK, a bot, a ghost or a proxy, who left with a ticket or a staff command, or when staff
// ended the round. The site knows the bosses by their profile names (contracts slender-heads.ts) and
// shares the daily limit with the Freak Fortress heads. heads.sp calls SlenderHeads_*.

#define SLENDER_HEADS_FORCED_SECONDS 1.0   // a win this soon after mp_forcewin is no win

static ConVar g_cvSlenderHeads;
static ConVar g_cvSlenderHeadsBoxing;
static ConVar g_cvSlenderHeadsPlayers;

static bool g_bSlenderHeadsRuns;                      // a round runs, and these are from its start:
static int g_iSlenderHeadsPlayers;                    // real players in it
static bool g_bSlenderHeadsIn[MAXPLAYERS + 1];        // this one was in it
static ArrayList g_hSlenderHeadsBeaten;               // boxing: profile names of the bosses that went down

static bool g_bSlenderHeadsOut[MAXPLAYERS + 1];       // got out, and at that moment:
static bool g_bSlenderHeadsOutUnfair[MAXPLAYERS + 1]; // was AFK, or a command did it
static int g_iSlenderHeadsTicket = -1;                // the tick of the last command that takes a player out
static float g_fSlenderHeadsForced = -SLENDER_HEADS_FORCED_SECONDS;

void SlenderHeads_Init()
{
	g_cvSlenderHeads = CreateConVar("titan_mvm_heads_sf", "10", "Slender Fortress boss heads (#4593): percent of the time a player who got out or outlasted the round gets the head of one of its bosses (0 off)", _, true, 0.0, true, 100.0);
	g_cvSlenderHeadsBoxing = CreateConVar("titan_mvm_heads_sf_boxing", "20", "Slender Fortress boxing maps: percent of the time a boss leaves its head when it goes down the first time in a round (0 off)", _, true, 0.0, true, 100.0);
	g_cvSlenderHeadsPlayers = CreateConVar("titan_mvm_heads_sf_players", "4", "Fewest real players at the start of a Slender Fortress round for a boss head; AFK players and bots do not count", _, true, 1.0, true, 32.0);
	g_hSlenderHeadsBeaten = new ArrayList(ByteCountToCells(BOSS_HEAD_KEY_BYTES));
	HookEvent("teamplay_round_win", Event_SlenderHeadsWin);
	AddCommandListener(Command_SlenderHeadsTicket, "sm_sf2_force_escape"); // staff, and the Escape Ticket
	AddCommandListener(Command_SlenderHeadsForced, "mp_forcewin");
}

void SlenderHeads_OnMapStart()
{
	SlenderHeads_Reset();
	g_iSlenderHeadsTicket = -1;
	g_fSlenderHeadsForced = -SLENDER_HEADS_FORCED_SECONDS;
}

void SlenderHeads_OnDisconnect(int client)
{
	g_bSlenderHeadsIn[client] = false;
	g_bSlenderHeadsOut[client] = false;
}

static void SlenderHeads_Reset()
{
	g_bSlenderHeadsRuns = false;
	g_iSlenderHeadsPlayers = 0;
	g_hSlenderHeadsBeaten.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		SlenderHeads_OnDisconnect(client);
	}
}

/** A real player, in the round from its start and still in it: who may take a head from the ground. */
bool SlenderHeads_MayTake(int client)
{
	return g_bSlenderHeadsIn[client] && TitanSlender_InRound(client) && !TitanAfk_Is(client);
}

public void SF2_OnRoundStateChange(int oldState, int newState)
{
	TitanSlenderRound state = view_as<TitanSlenderRound>(newState);
	if (state == TitanSlender_Active)
	{
		SlenderHeads_Begin();
	}
	else if (state != TitanSlender_Escape && state != TitanSlender_Outro)
	{
		SlenderHeads_Reset();
		Heads_Clear(); // the round before is over: nobody takes its heads now
	}
}

/** The boss comes out: who is in the round, and how many of them are real players. */
static void SlenderHeads_Begin()
{
	SlenderHeads_Reset();
	if (!TitanSlender_IsRunning() || GetFeatureStatus(FeatureType_Native, "SF2_GetBossName") != FeatureStatus_Available)
	{
		return;
	}
	g_bSlenderHeadsRuns = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Visitor_IsPlayer(client) && TitanSlender_InRound(client) && !TitanAutoplay_Is(client))
		{
			g_bSlenderHeadsIn[client] = true;
			g_iSlenderHeadsPlayers += TitanAfk_Is(client) ? 0 : 1;
		}
	}
}

// ---- normal maps: who made it ----

/** The console (an item or the owner's) or staff. Anybody else may type the command, and it does nothing. */
static bool SlenderHeads_IsCommand(int client, const char[] command)
{
	return client == 0 || CheckCommandAccess(client, command, ADMFLAG_SLAY);
}

public Action Command_SlenderHeadsTicket(int client, const char[] command, int argc)
{
	if (SlenderHeads_IsCommand(client, command))
	{
		g_iSlenderHeadsTicket = GetGameTickCount();
	}
	return Plugin_Continue;
}

public Action Command_SlenderHeadsForced(int client, const char[] command, int argc)
{
	if (SlenderHeads_IsCommand(client, command))
	{
		g_fSlenderHeadsForced = GetGameTime();
	}
	return Plugin_Continue;
}

/** Remembered now: who waits for the others after this may well go AFK. */
public void SF2_OnClientEscape(int client)
{
	g_bSlenderHeadsOut[client] = true;
	g_bSlenderHeadsOutUnfair[client] = SlenderHeads_OutUnfair(client);
}

static bool SlenderHeads_OutUnfair(int client)
{
	return g_iSlenderHeadsTicket == GetGameTickCount() || TitanAfk_Is(client);
}

public void Event_SlenderHeadsWin(Event event, const char[] name, bool dontBroadcast)
{
	bool runs = g_bSlenderHeadsRuns;
	g_bSlenderHeadsRuns = false;
	if (!runs || !TitanSlender_IsRunning() || SlenderHeads_IsBoxing() || BossHeads_Stopped() || !Heads_Active(true))
	{
		return;
	}
	ArrayList bosses = SlenderHeads_Bosses();
	bool red = event.GetInt("team") == view_as<int>(TFTeam_Red);
	bool forced = GetGameTime() - g_fSlenderHeadsForced < SLENDER_HEADS_FORCED_SECONDS;
	int fair = 0, given = 0;
	for (int client = 1; client <= MaxClients && bosses.Length > 0; client++)
	{
		if (!g_bSlenderHeadsIn[client] || !Visitor_IsPlayer(client) || TitanAutoplay_Is(client))
		{
			continue;
		}
		bool escaped = SF2_DidClientEscape(client);
		// The last one out wins the round before the mode says that they got out.
		bool unfair = escaped && g_bSlenderHeadsOut[client] ? g_bSlenderHeadsOutUnfair[client] : SlenderHeads_OutUnfair(client);
		bool made = SlenderHead_Made(TitanSlender_InRound(client), escaped, red);
		if (!SlenderHead_Fair(made, !unfair, forced, g_iSlenderHeadsPlayers, g_cvSlenderHeadsPlayers.IntValue))
		{
			continue;
		}
		fair++;
		if (GetRandomInt(1, 100) > g_cvSlenderHeads.IntValue || BossHeads_IsFull(client) || !TitanAPI_IsPlayerLoaded(client))
		{
			continue;
		}
		char boss[BOSS_HEAD_KEY_BYTES];
		bosses.GetString(GetRandomInt(0, bosses.Length - 1), boss, sizeof(boss));
		PrecacheSound(HEADS_SOUND_PICKUP);
		given += Heads_Send(client, view_as<int>(TFClass_Soldier), HEADS_SF, boss, INVALID_ENT_REFERENCE) ? 1 : 0;
	}
	LogMessage("titan-mvm: Slender heads: round over, %d bosses, %d real players at its start, %d made it%s, %d get a head", bosses.Length, g_iSlenderHeadsPlayers, fair, forced ? " (ended by staff)" : "", given);
	delete bosses;
}

/** The profile names of the bosses that are out, each once. */
static ArrayList SlenderHeads_Bosses()
{
	ArrayList names = new ArrayList(ByteCountToCells(BOSS_HEAD_KEY_BYTES));
	char name[BOSS_HEAD_KEY_BYTES];
	for (int boss = 0; boss < SF2_GetMaxBossCount(); boss++)
	{
		SF2_GetBossName(boss, name, sizeof(name));
		if (name[0] != '\0' && names.FindString(name) == -1)
		{
			names.PushString(name);
		}
	}
	return names;
}

// ---- boxing maps: a boss goes down ----

static bool SlenderHeads_IsBoxing()
{
	return GetFeatureStatus(FeatureType_Native, "SF2_IsBoxingMap") == FeatureStatus_Available && SF2_IsBoxingMap();
}

/** A boss went down. It gets up again, so only the first time in a round counts. */
public void SF2_OnBossStunned(int bossIndex, int client)
{
	if (!g_bSlenderHeadsRuns || !SlenderHeads_IsBoxing())
	{
		return;
	}
	char name[BOSS_HEAD_KEY_BYTES];
	SF2_GetBossName(bossIndex, name, sizeof(name));
	if (name[0] == '\0' || g_hSlenderHeadsBeaten.FindString(name) != -1)
	{
		return;
	}
	g_hSlenderHeadsBeaten.PushString(name);
	if (g_iSlenderHeadsPlayers < g_cvSlenderHeadsPlayers.IntValue)
	{
		LogMessage("titan-mvm: Slender heads: none for %s, %d real players", name, g_iSlenderHeadsPlayers);
		return;
	}
	if (GetRandomInt(1, 100) <= g_cvSlenderHeadsBoxing.IntValue && !BossHeads_Stopped() && Heads_Active(true))
	{
		SlenderHeads_Drop(bossIndex, name);
	}
}

static void SlenderHeads_Drop(int bossIndex, const char[] name)
{
	int boss = SF2_BossIndexToEntIndex(bossIndex);
	if (!Titan_IsValidEnt(boss) || !Titan_CanSpawnEntity())
	{
		return;
	}
	// The model it wears right now: every player has it already.
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(boss, Prop_Data, "m_ModelName", model, sizeof(model));
	if (model[0] == '\0' || !IsModelPrecached(model))
	{
		LogMessage("titan-mvm: Slender heads: the head of %s cannot lie here", name);
		return;
	}
	int head = Heads_DispatchProp("prop_dynamic_override", model, 1.0, GetEntProp(boss, Prop_Send, "m_nSkin"));
	if (head == -1)
	{
		return;
	}
	float low[3], high[3], at[3], angles[3];
	GetEntPropVector(head, Prop_Send, "m_vecMins", low);
	GetEntPropVector(head, Prop_Send, "m_vecMaxs", high);
	float scale = SlenderHead_Scale(high[2] - low[2]);
	SetEntPropFloat(head, Prop_Send, "m_flModelScale", scale);
	SetEntProp(head, Prop_Send, "m_nSequence", GetEntProp(boss, Prop_Send, "m_nSequence")); // not with its arms out
	GetEntPropVector(boss, Prop_Data, "m_vecAbsOrigin", at);
	at[2] += 40.0;
	Extras_ToFloor(at, low[2] < 0.0 ? 1.0 - low[2] * scale : 1.0);
	angles[1] = GetRandomFloat(0.0, 360.0);
	TeleportEntity(head, at, angles, NULL_VECTOR);
	PrecacheSound(HEADS_SOUND_DROP);
	PrecacheSound(HEADS_SOUND_PICKUP);
	int slot = Heads_Put(head, view_as<int>(TFClass_Soldier), HEADS_SF);
	strcopy(g_sHeadKey[slot], sizeof(g_sHeadKey[]), name);
	g_iHeadNotTeam[slot] = view_as<int>(TFTeam_Blue); // who waits or was caught
	char title[64];
	if (GetFeatureStatus(FeatureType_Native, "SF2_GetBossProfileString") == FeatureStatus_Available)
	{
		SF2_GetBossProfileString(name, "name", title, sizeof(title));
	}
	LogMessage("titan-mvm: Slender heads: %s left its head", name);
	BossHeads_Tell(title[0] != '\0' ? title : "the boss");
}
