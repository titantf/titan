// Instant Achievement + Strange Farming: idle players go to the opposing spawn; configs/strange_config.txt.

// ===========================================================================
// Strange farming: idle players go to the opposing team's spawn
// ===========================================================================

// Index into g_SpawnPoints / g_IdleColors for a team, or -1 when not on RED or BLU.
int TeamIndex(int team)
{
	if (team == 2) {
		return 0;
	}
	if (team == 3) {
		return 1;
	}
	return -1;
}

// An AFK player to stand in the opposing spawn. Not a bot, our own target or a player the server plays for.
bool IsIdleTarget(int client)
{
	return IsOn() && IsClientInGame(client) && !FarmTarget_Is(client) && TitanAfk_Is(client) && !IsUnlocking(client)
		&& !TitanAutoplay_Is(client) && TeamIndex(GetClientTeam(client)) >= 0;
}

// The shared AFK state changed (include/titan/afk.inc): 60 seconds without a key, or !afk.
void TitanAfk_OnChanged(int client, bool afk)
{
	if (afk) {
		StartIdle(client);
	} else if (g_IsIdle[client]) {
		ReturnFromIdle(client);
	}
}

public void Titan_OnAutoplayStart(int client)
{
	if (g_IsIdle[client]) {
		ReturnFromIdle(client);
	}
}

public void Titan_OnAutoplayStop(int client)
{
	StartIdle(client);
}

void StartIdle(int client)
{
	if (!IsIdleTarget(client) || g_IsIdle[client]) {
		return;
	}
	g_IsIdle[client] = true;
	PrintToChat(client, TITAN_PLAIN ... "You are AFK: you stand in the enemy spawn, so players can level strange weapons on you. Press any key to come back.");
	if ((g_IdleConfig & IDLE_KillPlayerOnIdle) && IsPlayerAlive(client)) {
		TF2_RespawnPlayer(client); // to the opposing spawn (Event_Spawn)
	}
}

void ReturnFromIdle(int client)
{
	g_IsIdle[client] = false;
	if (g_IdleConfig & IDLE_ColorIdlePlayer) {
		SetEntityRenderColor(client, 255, 255, 255, 255);
		SetEntityRenderMode(client, RENDER_NORMAL);
	}
	if (!IsPlayerAlive(client)) {
		return; // titan-server respawns them
	}
	if (FarmPerks_IsHired(client)) {
		SetEntityMoveType(client, MOVETYPE_WALK); // paid to stand here (#1758): stays in place, and can walk away
		return;
	}
	if (g_IdleConfig & IDLE_RespawnPlayerOnReturn) {
		TF2_RespawnPlayer(client);
	} else {
		SetEntityMoveType(client, MOVETYPE_WALK);
	}
}

// Hides the kill feed line of the deaths of idle players and of our own target. titan-server respawns them (titan-server/idle.sp).
public Action Event_DeathPre(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && (g_IsIdle[client] || FarmTarget_Is(client))) {
		event.BroadcastDisabled = true;
	}
	return Plugin_Continue;
}

// Learns each team's spawn from its first spawn on the map, bots too; idle players go to the opposing one.
public void Event_Spawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client <= 0 || !IsClientInGame(client) || !IsPlayerAlive(client)) {
		return;
	}
	int own = TeamIndex(GetClientTeam(client));
	if (own < 0) {
		return;
	}
	if (IsVectorEmpty(g_SpawnPoints[own])) {
		GetClientAbsOrigin(client, g_SpawnPoints[own]);
	}
	g_IsIdle[client] = IsIdleTarget(client);
	if (g_IsIdle[client] || FarmTarget_Is(client)) {
		RequestFrame(Frame_PlaceIdle, GetClientUserId(client)); // after the game and other plugins are done with the spawn
	}
}

public void Frame_PlaceIdle(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsClientInGame(client) && IsPlayerAlive(client) && (g_IsIdle[client] || FarmTarget_Is(client))) {
		Idle_Place(client);
	}
}

// Puts an AFK player, or our own target, in the opposing spawn.
void Idle_Place(int client)
{
	int own = TeamIndex(GetClientTeam(client));
	if (own < 0 || IsVectorEmpty(g_SpawnPoints[1 - own])) {
		return; // nobody has spawned on the other team yet: the next spawn moves them
	}

	float noVelocity[3];
	TeleportEntity(client, g_SpawnPoints[1 - own], NULL_VECTOR, noVelocity);
	if (g_IdleConfig & IDLE_ColorIdlePlayer) {
		SetEntityRenderColor(client, g_IdleColors[own][0], g_IdleColors[own][1], g_IdleColors[own][2], g_IdleColors[own][3]);
		SetEntityRenderMode(client, g_IdleColors[own][3] < 255 ? RENDER_TRANSALPHA : RENDER_NORMAL);
	}
	if (g_IdleConfig & IDLE_DisableMovement) {
		SetEntityMoveType(client, MOVETYPE_NONE);
	}
	if (g_IdleConfig & IDLE_RemoveWeapons) {
		TF2_RemoveAllWeapons(client);
	}
	if (g_IdleConfig & IDLE_NearDeath) {
		SetEntityHealth(client, 10);
	}
	if (FarmTarget_Is(client)) {
		FarmTarget_Placed(client);
	}
}

bool IsVectorEmpty(const float vec[3])
{
	return FloatAbs(vec[0]) < 0.1 && FloatAbs(vec[1]) < 0.1 && FloatAbs(vec[2]) < 0.1;
}

// ---------------------------------------------------------------------------
// Config: configs/strange_config.txt
// ---------------------------------------------------------------------------

void LoadConfig()
{
	g_IdleConfig = 0;
	for (int t = 0; t < 2; t++) {
		for (int c = 0; c < 4; c++) {
			g_IdleColors[t][c] = 255;
		}
	}

	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), CONFIG_PATH);
	if (!FileExists(path)) {
		LogError("%s is missing: idle players go to the opposing spawn only when they die.", path);
		return;
	}

	SMCParser parser = new SMCParser();
	parser.OnKeyValue = Config_KeyValue;
	SMCError err = parser.ParseFile(path);
	delete parser;
	if (err != SMCError_Okay) {
		LogError("Could not read %s (error %d).", path, err);
	}

	// Colouring stays off while both colours are plain white.
	bool coloured = false;
	for (int t = 0; t < 2; t++) {
		for (int c = 0; c < 4; c++) {
			if (g_IdleColors[t][c] != 255) {
				coloured = true;
			}
		}
	}
	if (!coloured) {
		g_IdleConfig &= ~IDLE_ColorIdlePlayer;
	}
}

public SMCResult Config_KeyValue(SMCParser smc, const char[] key, const char[] value, bool key_quotes, bool value_quotes)
{
	if (StrEqual(key, "Spawn Location 1", false) || StrEqual(key, "Spawn Location 2", false)) {
		int t = StrEqual(key, "Spawn Location 2", false) ? 1 : 0;
		char parts[3][16];
		ExplodeString(value, " ", parts, sizeof(parts), sizeof(parts[]));
		for (int k = 0; k < 3; k++) {
			g_SpawnPoints[t][k] = StringToFloat(parts[k]);
		}
	} else if (StrEqual(key, "Idle Colors 1", false) || StrEqual(key, "Idle Colors 2", false)) {
		int t = StrEqual(key, "Idle Colors 2", false) ? 1 : 0;
		char parts[4][8];
		ExplodeString(value, " ", parts, sizeof(parts), sizeof(parts[]));
		for (int c = 0; c < 4; c++) {
			g_IdleColors[t][c] = StringToInt(parts[c]);
		}
	} else {
		int bit = 0;
		if (StrEqual(key, "Disable Movement", false)) {
			bit = IDLE_DisableMovement;
		} else if (StrEqual(key, "Remove Weapons", false)) {
			bit = IDLE_RemoveWeapons;
		} else if (StrEqual(key, "Kill Players", false)) {
			bit = IDLE_KillPlayerOnIdle;
		} else if (StrEqual(key, "Respawn Player On Return", false)) {
			bit = IDLE_RespawnPlayerOnReturn;
		} else if (StrEqual(key, "Color Idle Players", false)) {
			bit = IDLE_ColorIdlePlayer;
		} else if (StrEqual(key, "Near Death", false)) {
			bit = IDLE_NearDeath;
		}
		if (bit != 0 && StringToInt(value) != 0) {
			g_IdleConfig |= bit;
		}
	}
	return SMCParse_Continue;
}
