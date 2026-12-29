// titan-mvm: the heads of Freak Fortress bosses (#4163). A win of the players over a boss on an ff2_
// or vsh_ map may leave its head where it fell, a small figure of the boss's own model: heads.sp shows
// it, takes it away and gives it to the first player of the winning team who walks over it.
//
// Only a real win counts: the boss was there from the start of the round, an enemy killed it, the
// round took a while, enough real players stood against it, and a human boss was at the keys. A boss
// who left, killed themselves or was slain by staff leaves nothing, and neither does one whose team won.
//
// The bosses with a head are in heads-pure.sp. heads.sp calls BossHeads_*.

native int FF2_GetBossIndex(int client);
native bool FF2_GetBossSpecial(int boss = 0, char[] buffer, int bufferLength, int bossMeaning = 0);
native int FF2_GetRoundState();

#define BOSS_HEADS_ROUND 1   // FF2_GetRoundState: the fight is on
#define BOSS_HEADS_MOST 4    // bosses that fall in one round

static ConVar g_cvBossHeads;
static ConVar g_cvBossHeadsPlayers;

static bool g_bBossHeadsMap;
static bool g_bBossHeadsRuns;                      // a round runs, and these are from its start:
static float g_fBossHeadsStart;
static int g_iBossHeadsPlayers;                    // real players against the boss
static int g_iBossHeadsUser[MAXPLAYERS + 1];       // userid of a boss, 0 for anyone else
static int g_iBossHeadsBoss[MAXPLAYERS + 1];       // which boss, -1 for one without a head
static int g_iBossHeadsKeys[MAXPLAYERS + 1];
static float g_fBossHeadsYaw[MAXPLAYERS + 1];
static float g_fBossHeadsMoved[MAXPLAYERS + 1];    // when the boss last touched mouse or keys
static bool g_bBossHeadsFull[MAXPLAYERS + 1];      // the site takes no more of this player today

static int g_iBossHeadsFallen;                     // bosses beaten this round, the round not won yet
static int g_iBossFallen[BOSS_HEADS_MOST];
static int g_iBossFallenTeam[BOSS_HEADS_MOST];
static float g_fBossFallenAt[BOSS_HEADS_MOST][3];

void BossHeads_Init()
{
	g_cvBossHeads = CreateConVar("titan_mvm_heads_ff2", "20", "Freak Fortress boss heads (#4163): percent of the players' wins after which the boss leaves its head (0 off)", _, true, 0.0, true, 100.0);
	g_cvBossHeadsPlayers = CreateConVar("titan_mvm_heads_ff2_players", "4", "Fewest real players against a Freak Fortress boss for a head; AFK players and bots do not count", _, true, 1.0, true, 32.0);
	HookEvent("player_death", Event_BossHeadsDeath);
	HookEvent("teamplay_round_win", Event_BossHeadsWin);
	HookEvent("teamplay_round_start", Event_BossHeadsRound, EventHookMode_PostNoCopy);
	CreateTimer(1.0, Timer_BossHeads, _, TIMER_REPEAT);
}

static bool g_bBossHeadsUnknown;                   // the site does not know boss heads yet: none on this map

/** True when bosses may leave heads on this map. */
bool BossHeads_OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	g_bBossHeadsMap = BossHead_IsMap(map);
	g_bBossHeadsRuns = false;
	g_bBossHeadsUnknown = false;
	g_iBossHeadsFallen = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iBossHeadsUser[client] = 0;
		g_bBossHeadsFull[client] = false;
	}
	return g_bBossHeadsMap;
}

void BossHeads_OnDisconnect(int client)
{
	g_iBossHeadsUser[client] = 0;
	g_bBossHeadsFull[client] = false;
}

/** The site cannot keep boss heads yet: the ones on the ground go, and no more drop on this map. */
void BossHeads_Stop()
{
	g_bBossHeadsUnknown = true;
	Heads_Clear();
	LogMessage("titan-mvm: boss heads: the site does not know them yet, none until the next map");
}

bool BossHeads_Stopped()
{
	return g_bBossHeadsUnknown;
}

/** The site takes no more boss heads of this player today. */
void BossHeads_SetFull(int client)
{
	g_bBossHeadsFull[client] = true;
}

bool BossHeads_IsFull(int client)
{
	return g_bBossHeadsFull[client];
}

public Action Timer_BossHeads(Handle timer)
{
	if (!g_bBossHeadsMap || GetFeatureStatus(FeatureType_Native, "FF2_GetRoundState") != FeatureStatus_Available)
	{
		return Plugin_Continue;
	}
	bool runs = FF2_GetRoundState() == BOSS_HEADS_ROUND;
	if (runs && !g_bBossHeadsRuns)
	{
		BossHeads_Begin();
	}
	else if (runs)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (g_iBossHeadsUser[client] != 0 && IsClientInGame(client))
			{
				BossHeads_Watch(client);
			}
		}
	}
	g_bBossHeadsRuns = runs;
	return Plugin_Continue;
}

/** A round begins: who the bosses are, and how many real players stand against them. */
static void BossHeads_Begin()
{
	g_fBossHeadsStart = GetGameTime();
	g_iBossHeadsPlayers = 0;
	g_iBossHeadsFallen = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iBossHeadsUser[client] = 0;
		if (!IsClientInGame(client))
		{
			continue;
		}
		int index = FF2_GetBossIndex(client);
		if (index < 0)
		{
			g_iBossHeadsPlayers += Visitor_IsPlayer(client) && !TitanAfk_Is(client) ? 1 : 0;
			continue;
		}
		char name[64];
		FF2_GetBossSpecial(index, name, sizeof(name), 0);
		g_iBossHeadsUser[client] = GetClientUserId(client);
		g_iBossHeadsBoss[client] = BossHead_Of(name);
		g_iBossHeadsKeys[client] = GetClientButtons(client);
		g_fBossHeadsMoved[client] = g_fBossHeadsStart;
		LogMessage("titan-mvm: boss heads: %s fights, %s", name, g_iBossHeadsBoss[client] == -1 ? "without a head of its own" : "and may leave its head");
	}
}

/** Notes when a boss last pressed something else or turned. */
static void BossHeads_Watch(int client)
{
	float eyes[3];
	GetClientEyeAngles(client, eyes);
	int keys = GetClientButtons(client);
	if (keys != g_iBossHeadsKeys[client] || FloatAbs(eyes[1] - g_fBossHeadsYaw[client]) > 1.0)
	{
		g_fBossHeadsMoved[client] = GetGameTime();
	}
	g_iBossHeadsKeys[client] = keys;
	g_fBossHeadsYaw[client] = eyes[1];
}

public void Event_BossHeadsDeath(Event event, const char[] name, bool dontBroadcast)
{
	int userid = event.GetInt("userid");
	int boss = GetClientOfUserId(userid);
	if (!g_bBossHeadsRuns || boss == 0 || g_iBossHeadsUser[boss] != userid || g_iBossHeadsBoss[boss] == -1
		|| g_iBossHeadsFallen >= BOSS_HEADS_MOST || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return;
	}
	g_iBossHeadsUser[boss] = 0; // one head a round, also when something brings the boss back
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	// Somebody who kills themselves or is slain counts for whoever hurt them last: that is no kill.
	bool killed = attacker != 0 && attacker != boss && IsClientInGame(attacker)
		&& GetClientTeam(attacker) != GetClientTeam(boss) && event.GetInt("customkill") != TF_CUSTOM_SUICIDE;
	float now = GetGameTime();
	float still = IsFakeClient(boss) ? 0.0 : now - g_fBossHeadsMoved[boss];
	bool away = !IsFakeClient(boss) && TitanAfk_Is(boss);
	if (away || !BossHead_Fair(killed, g_iBossHeadsPlayers, g_cvBossHeadsPlayers.IntValue, now - g_fBossHeadsStart, still))
	{
		LogMessage("titan-mvm: boss heads: none for this boss: %s, %d players, %.0f seconds, %s", killed ? "killed" : "not killed by a player", g_iBossHeadsPlayers, now - g_fBossHeadsStart, away || still > BOSS_HEAD_STILL_SECONDS ? "AFK" : "not AFK");
		return;
	}
	int fallen = g_iBossHeadsFallen++;
	g_iBossFallen[fallen] = g_iBossHeadsBoss[boss];
	g_iBossFallenTeam[fallen] = GetClientTeam(boss);
	GetClientAbsOrigin(boss, g_fBossFallenAt[fallen]);
}

public void Event_BossHeadsWin(Event event, const char[] name, bool dontBroadcast)
{
	int count = g_iBossHeadsFallen, team = event.GetInt("team");
	g_iBossHeadsFallen = 0;
	if (team <= view_as<int>(TFTeam_Spectator) || g_bBossHeadsUnknown)
	{
		return; // nobody won, or nobody could keep a head
	}
	for (int fallen = 0; fallen < count; fallen++)
	{
		if (g_iBossFallenTeam[fallen] != team && GetRandomInt(1, 100) <= g_cvBossHeads.IntValue && Heads_Active(true))
		{
			BossHeads_Drop(fallen);
		}
	}
}

/** The heads of the round before are gone with the map's own things: nobody takes one now. */
public void Event_BossHeadsRound(Event event, const char[] name, bool dontBroadcast)
{
	g_iBossHeadsFallen = 0;
	if (g_bBossHeadsMap)
	{
		Heads_Clear();
	}
}

static void BossHeads_Drop(int fallen)
{
	int boss = g_iBossFallen[fallen];
	char model[PLATFORM_MAX_PATH], title[64];
	float scale = BossHead_Model(boss, model, sizeof(model));
	BossHead_Name(boss, title, sizeof(title));
	// The boss had this model on, so it is ready. Another one would be the head of somebody else.
	if (!IsModelPrecached(model) || !Titan_CanSpawnEntity())
	{
		LogMessage("titan-mvm: boss heads: the head of %s cannot lie here", title);
		return;
	}
	int head = Heads_DispatchProp("prop_dynamic_override", model, scale, 0);
	if (head == -1)
	{
		return;
	}
	float at[3], angles[3];
	at = g_fBossFallenAt[fallen];
	at[2] += 40.0;
	Extras_ToFloor(at, 1.0);
	angles[1] = GetRandomFloat(0.0, 360.0);
	TeleportEntity(head, at, angles, NULL_VECTOR);
	SetVariantString("Stand_MELEE");
	AcceptEntityInput(head, "SetAnimation");
	int slot = Heads_Put(head, view_as<int>(TFClass_Soldier), HEADS_FF2);
	BossHead_Key(boss, g_sHeadKey[slot], sizeof(g_sHeadKey[]));
	g_iHeadNotTeam[slot] = g_iBossFallenTeam[fallen];
	LogMessage("titan-mvm: boss heads: %s left its head", title);
	BossHeads_Tell(title);
}

void BossHeads_Tell(const char[] title)
{
	Titan_PrintPlainAll("The head of %s%s%s is on the ground. Walk over it to keep it.", TITAN_COLOR_GOLD, title, TITAN_TAG_TEXT_COLOR);
}
