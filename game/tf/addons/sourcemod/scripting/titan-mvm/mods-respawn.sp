// titan-mvm: Hardcore and No Respawns, two run modifiers (#883, ported from Renown's
// playlist_effects.inc and playlist_no_respawn.inc, AGPL-3.0). The rest is in mods.sp.
//
//   Hardcore: no grave revives (their markers are removed), and a defender who goes down during a
//     wave stays down until it ends. The Medic of the revive the Medic team contract is no
//     defender: its marker stays.
//   No Respawns: a defender who goes down never respawns on their own, not when a wave ends either.
//     Only a grave revive brings them back. When every defender is down during a wave, the robots
//     take the wave and it starts again, with everyone back (TF2 respawns them).
//
// TF2 respawns defenders by RED's respawn wave time, so it is held very high: by Hardcore while a
// wave runs, by No Respawns all the time. The one second tick of mods.sp puts it back when TF2
// resets it. When neither holds it any more, RED's own time comes back and the downed respawn;
// someone a teammate is reviving at that moment is left to the revive first (#1680).

#undef REQUIRE_PLUGIN
#include <titan/revives>
#define REQUIRE_PLUGIN

#define MODS_WIPE_DELAY 1.0      // after a death: a revive on the same tick and TF2's death handling are done
#define MODS_RESPAWN_DELAY 0.5   // after the hold ends, before the downed respawn
#define MODS_REVIVE_MARKER "titan_revive_marker" // targetname of titan-revives' markers; TF2's own have none
#define MODS_REVIVE_TRIES 40     // looks at a player who is being revived, MODS_RESPAWN_DELAY apart (20 s)

static bool g_bModsHeld;            // RED's respawn time is held
static float g_fModsSavedRespawn;   // RED's own respawn time
static int g_iModsPropOk = -1;      // m_TeamRespawnWaveTimes exists: 1 yes, 0 no, -1 not checked yet
static int g_iModsReviveTries;      // looks so far at the downed who are being revived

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

/** RED's own respawn time back; the downed respawn a moment later when `respawnDowned`. */
void Mods_ReleaseRespawns(bool respawnDowned)
{
	if (!g_bModsHeld)
	{
		return;
	}
	g_bModsHeld = false;
	if (Mods_RespawnPropOk())
	{
		GameRules_SetPropFloat("m_TeamRespawnWaveTimes", g_fModsSavedRespawn, view_as<int>(TFTeam_Red), true);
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
	if (Mods_Has(MODS_NO_RESPAWNS))
	{
		Titan_PrintHint(client, "No Respawns\nOnly a revive at your grave brings you back");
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
