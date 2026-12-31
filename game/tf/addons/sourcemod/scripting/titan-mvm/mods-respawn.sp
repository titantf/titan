// titan-mvm: Hardcore and No Respawns, two run modifiers (#883, ported from Renown's
// playlist_effects.inc and playlist_no_respawn.inc, AGPL-3.0). The rest is in mods.sp.
//
//   Hardcore: no grave revives (their markers are removed), and a defender who goes down during a
//     wave stays down until it ends. The Medic of the revive the Medic team contract is no
//     defender: its marker stays.
//   No Respawns: a defender who goes down never respawns on their own, not when a wave ends either:
//     TF2 brings everyone back when a wave is won, so they go down again (#4956, unless Hardcore is on too).
//     Only a grave revive brings them back. When every defender is down during a wave, the robots
//     take the wave and it starts again, with everyone back (TF2 respawns them).
//
// TF2 respawns defenders by RED's respawn wave time, so it is held very high: by Hardcore while a
// wave runs, by No Respawns all the time. The one second tick of mods.sp puts it back when TF2
// resets it. When neither holds it any more, RED's own time comes back and the downed respawn;
// someone a teammate is reviving at that moment is left to the revive first (#1680).
//
// Three respawns of TF2 do not wait for that time (#3604): a Scout's, which only looks at the time of their death
// (Mods_HoldScout), and a buyback and a class pick between two waves (Mods_OnRespawnCommand).
//
// Who is down is remembered by account: TF2 spawns a player who leaves and comes back as soon as they
// pick a class, so they go down again. A defender who is dead but did not go down (they come from the
// spectators in the middle of a wave) would wait for a respawn wave that never comes: they spawn at once.

#undef REQUIRE_PLUGIN
#include <titan/revives>
#define REQUIRE_PLUGIN

#define MODS_WIPE_DELAY 1.0      // after a death: a revive on the same tick and TF2's death handling are done
#define MODS_RESPAWN_DELAY 0.5   // after the hold ends, before the downed respawn
#define MODS_REVIVE_MARKER "titan_revive_marker" // targetname of titan-revives' markers; TF2's own have none
#define MODS_STATE_DYING 3       // CTFPlayer's m_nPlayerState during the death animation and freeze cam
#define MODS_REVIVE_TRIES 40     // looks at a player who is being revived, MODS_RESPAWN_DELAY apart (20 s)

static bool g_bModsHeld;            // RED's respawn time is held
static float g_fModsSavedRespawn;   // RED's own respawn time
static int g_iModsPropOk = -1;      // m_TeamRespawnWaveTimes exists: 1 yes, 0 no, -1 not checked yet
static int g_iModsReviveTries;      // looks so far at the downed who are being revived
static StringMap g_hModsDown;       // account ids of the defenders who are down, also of those who left
static bool g_bModsDownHere[MAXPLAYERS + 1];   // went down since they came to the server
static int g_iModsDownTick[MAXPLAYERS + 1];    // the tick of that
static int g_iModsWonTick = -1;                // the tick a wave was won in, while the downed stay down
static bool g_bModsWaveBack[MAXPLAYERS + 1];   // TF2 brought them back for that: they go down again

void Mods_RespawnInit()
{
	g_hModsDown = new StringMap();
	HookEvent("teamplay_round_start", Event_ModsRoundStart, EventHookMode_PostNoCopy);
	HookEvent("player_team", Event_ModsLeftTeam);
	HookEvent("mvm_wave_complete", Event_ModsWaveWon, EventHookMode_PostNoCopy);
	AddCommandListener(Mods_OnRespawnCommand, "td_buyback");
	AddCommandListener(Mods_OnRespawnCommand, "joinclass");
}

static bool Mods_RespawnPropOk()
{
	if (g_iModsPropOk == -1)
	{
		g_iModsPropOk = FindSendPropInfo("CTFGameRulesProxy", "m_TeamRespawnWaveTimes") != -1 ? 1 : 0;
		if (g_iModsPropOk == 0)
		{
			LogError("titan-mvm: m_TeamRespawnWaveTimes not found; Hardcore and No Respawns cannot hold respawns");
		}
	}
	return g_iModsPropOk == 1 && FindEntityByClassname(-1, "tf_gamerules") != -1;
}

/** A wave is running (not between waves, not its end screen). */
bool Mods_WaveRunning()
{
	return Mvm_Playing() && GameRules_GetRoundState() == RoundState_RoundRunning && !Mission_BetweenWaves();
}

/** Each second and when a modifier changes: hold RED's respawns, or let them go. */
void Mods_TickRespawns()
{
	if (!Mods_HoldsRespawns(g_iMods, Mods_WaveRunning()))
	{
		Mods_ReleaseRespawns(true);
		return;
	}
	if (!Mods_RespawnPropOk())
	{
		return;
	}
	float now = GameRules_GetPropFloat("m_TeamRespawnWaveTimes", view_as<int>(TFTeam_Red));
	if (now >= MODS_RESPAWN_LOCK - 1.0)
	{
		return;
	}
	// Not held yet, or TF2 set a new time of its own: that is the one to give back.
	g_fModsSavedRespawn = now;
	g_bModsHeld = true;
	GameRules_SetPropFloat("m_TeamRespawnWaveTimes", MODS_RESPAWN_LOCK, view_as<int>(TFTeam_Red), true);
}

// ---- the respawns that do not wait ----

/** A buyback, or a class pick between two waves: not while the player has to stay down. */
public Action Mods_OnRespawnCommand(int client, const char[] command, int argc)
{
	if (client < 1 || !g_bModsHeld || !g_bModsDownHere[client] || !IsClientInGame(client) || IsPlayerAlive(client)
		|| !Mods_CommandRespawns(command, GameRules_GetRoundState() == RoundState_BetweenRounds))
	{
		return Plugin_Continue;
	}
	Titan_PrintToChat(client, "You are down: that would bring you back, and this run is played without respawns.");
	return Plugin_Handled;
}

/**
 * TF2 brings a RED Scout back when the freeze cam ends. It counts from the time of their death, so that one goes far
 * ahead once TF2 no longer counts them as dying: in the same command, before TF2 looks at who may respawn. Not
 * earlier, the freeze cam needs the real time.
 */
static void Mods_HoldScout(int client)
{
	if (TF2_GetPlayerClass(client) == TFClass_Scout)
	{
		SDKUnhook(client, SDKHook_PreThinkPost, Mods_ScoutThink);
		SDKHook(client, SDKHook_PreThinkPost, Mods_ScoutThink);
	}
}

public void Mods_ScoutThink(int client)
{
	if (g_bModsHeld && g_bModsDownHere[client] && !IsPlayerAlive(client))
	{
		if (GetEntProp(client, Prop_Send, "m_nPlayerState") == MODS_STATE_DYING)
		{
			return;
		}
		SetEntPropFloat(client, Prop_Send, "m_flDeathTime", GetGameTime() + MODS_RESPAWN_LOCK);
	}
	SDKUnhook(client, SDKHook_PreThinkPost, Mods_ScoutThink);
}

/** The hold ends: the held Scouts died just now, for TF2. */
static void Mods_ReleaseScouts()
{
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsPlayerAlive(client)
			&& GetEntPropFloat(client, Prop_Send, "m_flDeathTime") > now + MODS_RESPAWN_LOCK / 2.0)
		{
			SetEntPropFloat(client, Prop_Send, "m_flDeathTime", now);
		}
	}
}

// ---- who is down ----

static bool Mods_DownKey(int client, char[] key, int maxlen)
{
	int account = GetSteamAccountID(client);
	IntToString(account, key, maxlen);
	return account != 0;
}

static void Mods_ClearDown()
{
	if (g_hModsDown != null)
	{
		g_hModsDown.Clear();
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bModsDownHere[client] = false;
		g_bModsWaveBack[client] = false;
	}
}

/** A lost wave starts again, or another mission: TF2 brings everyone back. */
public void Event_ModsRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Mods_ClearDown();
}

/**
 * A wave is won: right after this TF2 brings back every defender who is down. Under No Respawns they stay down, but
 * not when nobody stands any more, and not with Hardcore, where the downed are back when the wave ends.
 */
public void Event_ModsWaveWon(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bModsHeld || !Mods_Has(MODS_NO_RESPAWNS) || Mods_Has(MODS_HARDCORE))
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mods_IsDefender(client) && IsPlayerAlive(client))
		{
			g_iModsWonTick = GetGameTickCount();
			return;
		}
	}
}

/**
 * TF2 kills a living player who leaves the team. Between two waves nobody was beaten: they come back alive.
 * In a wave it counts, or a walk to the spectators would be a free heal.
 */
public void Event_ModsLeftTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && !event.GetBool("disconnect") && g_bModsDownHere[client] && g_iModsDownTick[client] == GetGameTickCount()
		&& event.GetInt("team") != view_as<int>(TFTeam_Red) && !Mods_WaveRunning())
	{
		Mods_SpawnedAgain(client);
	}
}

/** The player leaves; their account stays down. */
void Mods_ForgetDown(int client)
{
	g_bModsDownHere[client] = false;
	g_bModsWaveBack[client] = false;
}

/** A player who went down here is not down any more: a revive, or the server brought them back. */
void Mods_SpawnedAgain(int client)
{
	if (!g_bModsDownHere[client])
	{
		return;
	}
	g_bModsDownHere[client] = false;
	if (g_iModsWonTick == GetGameTickCount())
	{
		// TF2 did this because the wave was won. Their account stays down, so Mods_TickDown
		// puts them down again.
		g_bModsWaveBack[client] = true;
		return;
	}
	char key[16];
	if (Mods_DownKey(client, key, sizeof(key)))
	{
		g_hModsDown.Remove(key);
	}
}

/** Each second while respawns are held: who came back to the server or with a won wave goes down again, who never went down spawns. */
void Mods_TickDown()
{
	RoundState state = GameRules_GetRoundState();
	if (!g_bModsHeld || (state != RoundState_RoundRunning && state != RoundState_BetweenRounds))
	{
		return;
	}
	char key[16];
	bool there;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mods_IsDefender(client) || g_bModsDownHere[client] || TF2_GetPlayerClass(client) == TFClass_Unknown)
		{
			continue;
		}
		bool left = Mods_DownKey(client, key, sizeof(key)) && g_hModsDown.GetValue(key, there);
		if (left && IsPlayerAlive(client))
		{
			if (g_bModsWaveBack[client])
			{
				LogMessage("titan-mvm: %N was down when the wave was won, they stay down", client);
				Titan_PrintToChat(client, "The wave is won, but you stay down until a revive at your grave.");
			}
			else
			{
				LogMessage("titan-mvm: %N went down before they left, they stay down", client);
				Titan_PrintToChat(client, "You were down when you left, so you stay down.");
			}
			g_bModsWaveBack[client] = false;
			ForcePlayerSuicide(client);
		}
		else if (!left && !IsPlayerAlive(client))
		{
			LogMessage("titan-mvm: %N joined while respawns are held, they spawn now", client);
			TF2_RespawnPlayer(client);
		}
	}
}

// ---- the hold ends ----

/** RED's own respawn time back; the downed respawn a moment later when `respawnDowned`. */
void Mods_ReleaseRespawns(bool respawnDowned)
{
	if (!g_bModsHeld)
	{
		return;
	}
	g_bModsHeld = false;
	Mods_ClearDown();
	Mods_ReleaseScouts();
	if (Mods_RespawnPropOk())
	{
		GameRules_SetPropFloat("m_TeamRespawnWaveTimes", g_fModsSavedRespawn, view_as<int>(TFTeam_Red), true);
		// TF2 sets the time of RED's next respawn wave when one has passed. The one it set during the hold is a day
		// away, and nobody would respawn before it.
		float next = GetGameTime() + (g_fModsSavedRespawn > 0.0 ? g_fModsSavedRespawn : 1.0);
		if (GameRules_GetPropFloat("m_flNextRespawnWave", view_as<int>(TFTeam_Red)) > next)
		{
			GameRules_SetPropFloat("m_flNextRespawnWave", next, view_as<int>(TFTeam_Red), true);
		}
	}
	if (respawnDowned)
	{
		g_iModsReviveTries = 0;
		CreateTimer(MODS_RESPAWN_DELAY, Timer_ModsRespawnDowned, g_iModsSerial, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_ModsRespawnDowned(Handle timer, any serial)
{
	// A lost wave's end screen: TF2 respawns everyone when the wave starts again.
	if (serial != g_iModsSerial || !Mvm_Playing() || g_bModsHeld || GameRules_GetRoundState() == RoundState_TeamWin)
	{
		return Plugin_Stop;
	}
	bool revives = ++g_iModsReviveTries < MODS_REVIVE_TRIES
		&& GetFeatureStatus(FeatureType_Native, "TitanRevives_IsHeld") == FeatureStatus_Available;
	bool again = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mods_IsDefender(client) || IsPlayerAlive(client))
		{
			continue;
		}
		if (revives && TitanRevives_IsHeld(client))
		{
			again = true;
			continue;
		}
		TF2_RespawnPlayer(client);
	}
	if (again)
	{
		CreateTimer(MODS_RESPAWN_DELAY, Timer_ModsRespawnDowned, serial, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Stop;
}

/** A defender went down (not a Dead Ringer feign). */
void Mods_DefenderDown(int client)
{
	if (!Mods_HoldsRespawns(g_iMods, Mods_WaveRunning()))
	{
		return;
	}
	Mods_TickRespawns();
	g_bModsDownHere[client] = true;
	g_iModsDownTick[client] = GetGameTickCount();
	Mods_HoldScout(client);
	char key[16];
	if (Mods_DownKey(client, key, sizeof(key)))
	{
		g_hModsDown.SetValue(key, true);
	}
	if (Mods_Has(MODS_NO_RESPAWNS))
	{
		Titan_PrintHint(client, Mods_Has(MODS_HARDCORE)
			? "No Respawns\nYou are back when this wave ends"
			: "No Respawns\nOnly a revive at your grave brings you back");
		Mods_CheckWipeSoon();
	}
	else
	{
		Titan_PrintHint(client, "Hardcore: no revives\nYou are back when this wave ends");
	}
}

/** No Respawns: count the defenders in a moment (at the next wave when none runs now). */
void Mods_CheckWipeSoon()
{
	if (Mods_Has(MODS_NO_RESPAWNS))
	{
		CreateTimer(MODS_WIPE_DELAY, Timer_ModsWipe, g_iModsSerial, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_ModsWipe(Handle timer, any serial)
{
	if (serial != g_iModsSerial || !Mods_Has(MODS_NO_RESPAWNS))
	{
		return Plugin_Stop;
	}
	if (!Mods_WaveRunning())
	{
		// Down between two waves: counted once the next one runs.
		return Plugin_Continue;
	}
	int defenders, alive;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mods_IsDefender(client))
		{
			defenders++;
			alive += IsPlayerAlive(client) ? 1 : 0;
		}
	}
	if (Mods_Wiped(defenders, alive))
	{
		LogMessage("titan-mvm: every defender is down under No Respawns (%d), the wave is lost", defenders);
		Titan_PrintToChatAll("%sEvery defender is down%s: the robots take the wave and it starts again.", TITAN_COLOR_BAD, TITAN_COLOR_DEFAULT);
		Mods_LoseWave();
	}
	return Plugin_Stop;
}

/** The robots win the wave: TF2's own wave lost, the way a deployed bomb does it. */
static void Mods_LoseWave()
{
	int entity = CreateEntityByName("game_round_win");
	if (entity == -1)
	{
		return;
	}
	char team[4];
	IntToString(view_as<int>(TFTeam_Blue), team, sizeof(team));
	DispatchKeyValue(entity, "TeamNum", team);
	DispatchKeyValue(entity, "force_map_reset", "1");
	DispatchSpawn(entity);
	SetVariantInt(view_as<int>(TFTeam_Blue));
	AcceptEntityInput(entity, "SetTeam");
	AcceptEntityInput(entity, "RoundWin");
	RemoveEntity(entity);
}

// ---- Hardcore's revive markers ----

void Mods_KillMarkers()
{
	int marker = -1;
	while ((marker = FindEntityByClassname(marker, "entity_revive_marker")) != -1)
	{
		if (!Mods_IsContractMarker(marker))
		{
			RemoveEntity(marker);
		}
	}
}

/** The downed Medic of a team contract (titan-missions, TitanRevives_AddMarker): a marker made by titan-revives for a bot. */
static bool Mods_IsContractMarker(int marker)
{
	char name[32];
	GetEntPropString(marker, Prop_Data, "m_iName", name, sizeof(name));
	int owner = GetEntPropEnt(marker, Prop_Send, "m_hOwner");
	return StrEqual(name, MODS_REVIVE_MARKER) && owner > 0 && owner <= MaxClients && IsClientInGame(owner) && IsFakeClient(owner);
}

/** A revive marker was made: Hardcore removes it once it is set up. */
void Mods_MarkerCreated(int entity)
{
	if (Mods_Has(MODS_HARDCORE))
	{
		RequestFrame(Frame_ModsKillMarker, EntIndexToEntRef(entity));
	}
}

public void Frame_ModsKillMarker(any reference)
{
	int marker = EntRefToEntIndex(reference);
	if (marker != INVALID_ENT_REFERENCE && IsValidEntity(marker) && Mods_Has(MODS_HARDCORE)
		&& !Mods_IsContractMarker(marker))
	{
		RemoveEntity(marker);
	}
}
