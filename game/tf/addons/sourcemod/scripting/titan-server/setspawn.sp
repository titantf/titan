// titan-server: guard for the third-party "Player Spawns" plugin (setspawn.smx,
// x1000 hub; titantf/titan#63). That plugin saves a spot with !setspawn or
// sm_setplayerspawn and teleports the player there on every spawn, with no team
// check and no hint on how to undo it, so a spot could sit in the enemy spawn.
// - !setspawn inside the enemy spawn room (or next to an enemy spawn point) is
//   refused; an accepted spot gets a "!clearspawn" hint;
// - a player teleported into the enemy spawn by a saved spot (set by staff, or
//   saved before a team change) gets the spot cleared and respawns normally;
// - a name that fits nobody or several players is answered here: that plugin
//   uses SourceMod's phrases for it without loading them, so it only errors.
// Only command listeners: nothing happens on a server without that plugin.

#define SETSPAWN_NEAR_SPAWN 192.0

bool g_bSetspawnSaved[MAXPLAYERS + 1];

void Setspawn_Init()
{
	AddCommandListener(Setspawn_OnSet, "sm_setspawn");
	AddCommandListener(Setspawn_OnSetPlayer, "sm_setplayerspawn");
	AddCommandListener(Setspawn_OnClear, "sm_clearspawn");
	AddCommandListener(Setspawn_OnClearPlayer, "sm_clearplayerspawn");
	HookEvent("player_spawn", Setspawn_OnSpawn);
}

void Setspawn_OnClientDisconnect(int client)
{
	g_bSetspawnSaved[client] = false;
}

static bool Setspawn_CanUse(int client, const char[] command)
{
	return client > 0 && IsClientInGame(client) && CommandExists(command) && CheckCommandAccess(client, command, ADMFLAG_GENERIC);
}

/** `pos` is inside a spawn room of another team, or next to another team's spawn point. */
static bool Setspawn_InEnemySpawn(const float pos[3], int team)
{
	float mins[3] = { -8.0, -8.0, 4.0 };
	float maxs[3] = { 8.0, 8.0, 64.0 };
	int ent = -1;
	while ((ent = FindEntityByClassname(ent, "func_respawnroom")) != -1)
	{
		int owner = GetEntProp(ent, Prop_Data, "m_iTeamNum");
		if (owner < 2 || owner == team)
		{
			continue;
		}
		Handle trace = TR_ClipRayHullToEntityEx(pos, pos, mins, maxs, MASK_ALL, ent);
		bool hit = TR_DidHit(trace);
		delete trace;
		if (hit)
		{
			return true;
		}
	}
	ent = -1;
	while ((ent = FindEntityByClassname(ent, "info_player_teamspawn")) != -1)
	{
		int owner = GetEntProp(ent, Prop_Data, "m_iTeamNum");
		if (owner < 2 || owner == team)
		{
			continue;
		}
		float spawn[3];
		GetEntPropVector(ent, Prop_Data, "m_vecAbsOrigin", spawn);
		if (GetVectorDistance(pos, spawn) <= SETSPAWN_NEAR_SPAWN)
		{
			return true;
		}
	}
	return false;
}

public Action Setspawn_OnSet(int client, const char[] command, int argc)
{
	if (!Setspawn_CanUse(client, "sm_setspawn") || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	if (Setspawn_InEnemySpawn(pos, GetClientTeam(client)))
	{
		ReplyToCommand(client, "%sYou cannot set your spawn inside the enemy spawn. Move out of it and try again.", TITAN_TAG_PLAIN);
		LogMessage("Refused sm_setspawn of %L inside the enemy spawn at %.0f %.0f %.0f", client, pos[0], pos[1], pos[2]);
		return Plugin_Handled;
	}
	g_bSetspawnSaved[client] = true;
	RequestFrame(Setspawn_Hint, GetClientUserId(client));
	return Plugin_Continue;
}

public void Setspawn_Hint(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsClientInGame(client))
	{
		PrintToChat(client, "%sType !clearspawn to go back to normal spawns.", TITAN_CHAT_TAG);
	}
}

public Action Setspawn_OnSetPlayer(int client, const char[] command, int argc)
{
	return Setspawn_MarkTargets(client, "sm_setplayerspawn", argc, true);
}

public Action Setspawn_OnClear(int client, const char[] command, int argc)
{
	if (client > 0)
	{
		g_bSetspawnSaved[client] = false;
	}
	return Plugin_Continue;
}

public Action Setspawn_OnClearPlayer(int client, const char[] command, int argc)
{
	return Setspawn_MarkTargets(client, "sm_clearplayerspawn", argc, false);
}

/** Notes whose spot changes. Handled = no such player: the answer was given here. */
static Action Setspawn_MarkTargets(int client, const char[] command, int argc, bool saved)
{
	if (argc < 1 || !CommandExists(command) || (client > 0 && !Setspawn_CanUse(client, command)))
	{
		return Plugin_Continue;
	}
	char pattern[MAX_TARGET_LENGTH];
	GetCmdArg(1, pattern, sizeof(pattern));
	int targets[MAXPLAYERS];
	char name[MAX_TARGET_LENGTH];
	bool ml;
	// No filter, as in that plugin, so both find the same players.
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), 0, name, sizeof(name), ml);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return Plugin_Handled;
	}
	for (int i = 0; i < count; i++)
	{
		if (!IsFakeClient(targets[i]))
		{
			g_bSetspawnSaved[targets[i]] = saved;
		}
	}
	return Plugin_Continue;
}

public void Setspawn_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (client > 0 && g_bSetspawnSaved[client])
	{
		// After the plugin's own player_spawn teleport.
		CreateTimer(0.1, Timer_SetspawnCheck, userid, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_SetspawnCheck(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0 || !IsClientInGame(client) || !IsPlayerAlive(client) || !g_bSetspawnSaved[client])
	{
		return Plugin_Stop;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	int team = GetClientTeam(client);
	if (team < 2 || !Setspawn_InEnemySpawn(pos, team))
	{
		return Plugin_Stop;
	}
	g_bSetspawnSaved[client] = false;
	ServerCommand("sm_clearplayerspawn #%d", userid);
	ServerExecute();
	LogMessage("Cleared the saved spawn of %L: it put them in the enemy spawn at %.0f %.0f %.0f", client, pos[0], pos[1], pos[2]);
	PrintToChat(client, "%sYour saved spawn was in the enemy spawn, so it was cleared. You spawn normally again.", TITAN_CHAT_TAG);
	TF2_RespawnPlayer(client);
	return Plugin_Stop;
}
