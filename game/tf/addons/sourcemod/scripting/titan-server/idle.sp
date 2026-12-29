// titan-server: idle server (titantf/titan#1530).
// `titan_idle 1` makes this an idle server, a quiet map to leave the game open on:
//   - players fight as on any server, and a dead one is back at once (Event_IdleDeath)
//   - an AFK player is not protected in the spawn room (titan-players/idle.sp)
//   - the match is filled to 8 with bots, and one leaves for each player who joins (idle-bots.sp)
//   - no time limit, no team limit, no all talk
//   - the grappling hook works and players can steer in the air, both as on x1000 (titantf/titan#3577)
//   - only players and staff change the map (Idle_ReloadMap, titantf/titan#1814)
//   - play gives no XP, credits or drops, only time played does (include/titan/nopay.inc, #1728), but it moves
//     contracts, quests and challenges, AFK or not (titan_idle_law); a chat line says so on join
//   - the name says "titan.tf <region> | Idle" and the gamemode is "Idle"
// Kicking for being AFK is off on every server already (cvars.sp); being AFK follows the same rules
// here as anywhere. Set by setup.sh (TITAN_IDLE=1, game/server/IDLE-SERVER.md) or by a server template
// in the admin panel (template.sp): one setting makes any server an idle server. Settings a template
// lists after titan_idle win over the ones below.

/** Seconds from a death to the respawn: the game is done with the death by then. */
#define IDLE_RESPAWN_DELAY 0.1

ConVar g_cvIdle;
static StringMap s_IdleOld;   // cvar -> its value before the idle settings
static bool s_bIdleOn;        // the idle settings are applied

static const char g_sIdleSettings[][2][32] =
{
	{ "mp_timelimit", "0" },
	{ "mp_winlimit", "0" },
	{ "mp_disable_respawn_times", "1" },
	{ "mp_teams_unbalance_limit", "0" },
	{ "mp_autoteambalance", "0" },
	{ "mp_scrambleteams_auto", "0" },
	{ "tf_bot_quota", "8" },
	{ "tf_bot_quota_mode", "fill" },
	{ "tf_bot_join_after_player", "1" },
	{ "sv_alltalk", "0" },
	{ "tf_grapplinghook_enable", "1" },
	{ "sv_airaccelerate", "150" },
	{ "sm_servertype", "Idle" }
};

void Idle_Init()
{
	s_IdleOld = new StringMap();
	// Not in cfg/sourcemod/titan-server.cfg: that runs after server.cfg and would put 0 back.
	g_cvIdle = CreateConVar("titan_idle", "0", "1 = idle server: no time limit, instant respawn, up to 8 bots that leave AFK players alone, no AFK spawn protection, named Idle (the name goes back at the next map change).", FCVAR_DONTRECORD, true, 0.0, true, 1.0);
	g_cvIdle.AddChangeHook(Idle_OnChanged);
	HookEvent("player_death", Event_IdleDeath);
	IdleBots_Init();
}

public void Idle_OnChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (convar.BoolValue)
	{
		Idle_Apply();
	}
	else
	{
		Idle_Undo();
	}
}

/**
 * The map to load when the server changes the map by itself: it is empty, or an update waits. That is
 * the next map, or this one when none is set. An idle server loads the same map again: only a vote or
 * an admin changes it.
 */
void Idle_ReloadMap(char[] map, int maxlen)
{
	if (g_cvIdle.BoolValue || !GetNextMap(map, maxlen) || !IsMapValid(map))
	{
		GetCurrentMap(map, maxlen);
	}
}

/** After Cvars_OnConfigsExecuted, which formats the name, and server.cfg, which sets a time limit. */
void Idle_OnConfigsExecuted()
{
	if (g_cvIdle.BoolValue)
	{
		Idle_Apply();
	}
}

static void Idle_Apply()
{
	IdleMaps_Apply();
	bool mesh = IdleBots_HasMesh();
	IdleBots_Set(mesh);
	char old[64];
	for (int i = 0; i < sizeof(g_sIdleSettings); i++)
	{
		ConVar cvar = FindConVar(g_sIdleSettings[i][0]);
		if (cvar == null)
		{
			LogMessage("Idle server: no cvar %s on this server", g_sIdleSettings[i][0]);
			continue;
		}
		if (!s_bIdleOn)
		{
			cvar.GetString(old, sizeof(old));
			s_IdleOld.SetString(g_sIdleSettings[i][0], old);
		}
		cvar.SetString(g_sIdleSettings[i][1], true);
		if (!mesh && StrEqual(g_sIdleSettings[i][0], "tf_bot_quota"))
		{
			cvar.SetString("0", true);
		}
	}
	s_bIdleOn = true;

	char region[16], mode[192];
	Names_Split(g_sOriginalHostname, region, sizeof(region), mode, sizeof(mode));
	Names_Format("titan.tf | Idle", region, g_sOriginalHostname, sizeof(g_sOriginalHostname));
	strcopy(g_sHostnameNoRegion, sizeof(g_sHostnameNoRegion), "Idle");
	FindConVar("hostname").SetString(g_sOriginalHostname, true, true);
	LogMessage("Idle server on: players can fight, instant respawn, no AFK spawn protection, no time limit (%s)", g_sOriginalHostname);
	if (mesh)
	{
		LogMessage("Idle server: up to 8 bots, one leaves for each player who joins");
	}
	else
	{
		LogMessage("Idle server: no bots, this map has no navigation mesh of its own (maps/<map>.nav)");
	}
}

/** Once per connection, after the first spawn (join.sp). */
void Idle_OnWelcome(int client)
{
	if (!TitanNoPay_Is())
	{
		return;
	}
	if (TitanNoPay_LawOn())
	{
		Titan_PrintPlain(client, "\x0799CCFFIdle server:\x01 kills, objectives and round wins give no XP or credits here, but they move your contracts, quests and challenges. Time played still pays. Guide: titan.tf/docs/servers#the-idle-server");
	}
	else
	{
		Titan_PrintPlain(client, "\x0799CCFFIdle server:\x01 kills, objectives and round wins pay nothing here. Time played still pays, and strange weapons still level up. Guide: titan.tf/docs/servers#the-idle-server");
	}
}

static void Idle_Undo()
{
	if (!s_bIdleOn)
	{
		return;
	}
	s_bIdleOn = false;
	IdleBots_Set(false);
	char old[64];
	for (int i = 0; i < sizeof(g_sIdleSettings); i++)
	{
		ConVar cvar = FindConVar(g_sIdleSettings[i][0]);
		if (cvar != null && s_IdleOld.GetString(g_sIdleSettings[i][0], old, sizeof(old)))
		{
			cvar.SetString(old, true);
		}
	}
	s_IdleOld.Clear();
	LogMessage("Idle server off: the settings from before are back, the name at the next map change");
}

/** mp_disable_respawn_times still leaves the death animation and the freeze cam, so the respawn is done here. */
public void Event_IdleDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_cvIdle.BoolValue || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return;
	}
	CreateTimer(IDLE_RESPAWN_DELAY, Timer_IdleRespawn, event.GetInt("userid"), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_IdleRespawn(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && g_cvIdle.BoolValue && IsClientInGame(client) && !IsPlayerAlive(client)
		&& GetClientTeam(client) > view_as<int>(TFTeam_Spectator) && TF2_GetPlayerClass(client) != TFClass_Unknown)
	{
		TF2_RespawnPlayer(client);
	}
	return Plugin_Stop;
}
