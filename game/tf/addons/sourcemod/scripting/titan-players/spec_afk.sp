// titan-players: who in spectator is AFK (#3174). idlesystem sees only keys and mouse moves that reach the server
// with a player's commands. In spectator the game turns a click into `spec_next` and never sends the key, so it
// takes somebody who only switches between players for idle.
// For spectators the clock is here: no key, mouse move, free camera move, spectator command, chat line, menu pick or
// vote for `sm_idlesystem_allowed` seconds is AFK, the first one after it is back. The state is the one of idle.sp:
// the same name tag, forwards and natives. Nobody is moved: a spectator who comes back stays in spectator, unless
// an arena mode put them there (arena_afk.sp).
// On a team idlesystem keeps the clock, but a dead player's click and a menu pick are commands there too: those
// give the player the time that a vote gives (Idle_Hold in idle.sp, #4812).

#define SPECAFK_CHECK 1.0
#define SPECAFK_ALLOWED 60.0       // without the cvar of idlesystem
#define SPECAFK_ROAMING 7          // OBS_MODE_ROAMING: the free camera, which only the player moves

static float s_flInputAt[MAXPLAYERS + 1];
static char s_sInput[MAXPLAYERS + 1][16];     // what the last input was, for the log
static int s_iKeys[MAXPLAYERS + 1];
static bool s_bQuiet[MAXPLAYERS + 1];         // over the time in spectator: the next input is a return
static bool s_bOwed[MAXPLAYERS + 1];          // idlesystem said idle while the clock here decided
static bool s_bSpectated[MAXPLAYERS + 1];     // in spectator at the last check
static float s_vCamera[MAXPLAYERS + 1][3];

/** After ArenaAfk_Init: a player who picks a team is handled there first. */
void SpecAfk_Init()
{
	static const char commands[][] =
	{
		"spec_next", "spec_prev", "spec_mode", "spec_player", "jointeam", "autoteam", "joinclass", "spectate",
		"menuselect", "voicemenu", "say", "say_team"
	};
	for (int i = 0; i < sizeof(commands); i++)
	{
		AddCommandListener(SpecAfk_OnClientCommand, commands[i]);
	}
	CreateTimer(SPECAFK_CHECK, Timer_SpecAfk, _, TIMER_REPEAT);
	LogMessage("titan-players: spectators without input go AFK too, after %.0f seconds (#3174)", SpecAfk_Allowed());
}

void SpecAfk_Reset(int client)
{
	s_flInputAt[client] = GetEngineTime();
	strcopy(s_sInput[client], sizeof(s_sInput[]), "join");
	s_iKeys[client] = 0;
	s_bQuiet[client] = false;
	s_bOwed[client] = false;
	s_bSpectated[client] = false;
}

static float SpecAfk_Allowed()
{
	ConVar allowed = FindConVar("sm_idlesystem_allowed");
	return allowed == null ? SPECAFK_ALLOWED : allowed.FloatValue;
}

/** The clock here decides, not idlesystem. */
bool SpecAfk_Decides(int client)
{
	return g_bIdleSystem && GetClientTeam(client) <= view_as<int>(TFTeam_Spectator);
}

/** idlesystem calls this spectator idle. The clock here knows better: log why they are not marked. */
void SpecAfk_OnIdleSystem(int client)
{
	s_bOwed[client] = true;
	float quiet = GetEngineTime() - s_flInputAt[client];
	if (!Idle_IsAway(client) && !SpecAfk_IsDue(quiet, SpecAfk_Allowed()))
	{
		LogMessage("titan-players: spectator %L is not AFK: last input %.0f s ago (%s), idlesystem saw none (#3174)",
			client, quiet, s_sInput[client]);
	}
}

/** Any sign of the player: a key, the mouse, a command, a vote. */
void SpecAfk_OnInput(int client, const char[] what)
{
	float quiet = GetEngineTime() - s_flInputAt[client];
	s_flInputAt[client] = GetEngineTime();
	strcopy(s_sInput[client], sizeof(s_sInput[]), what);
	s_bOwed[client] = false;
	if (!s_bQuiet[client])
	{
		return;
	}
	s_bQuiet[client] = false;
	if (Idle_IsAway(client))
	{
		LogMessage("titan-players: spectator back %L after %.0f s without input, by %s (#3174)", client, quiet, what);
		Idle_SetBack(client);
	}
}

/** Every command of a player (OnPlayerRunCmdPost in idle.sp). While the server plays for them the keys are the bot's. */
void SpecAfk_OnKeys(int client, int buttons, bool mouse)
{
	bool input = SpecAfk_IsInput(buttons, s_iKeys[client], mouse);
	s_iKeys[client] = buttons;
	if (input && !TitanAutoplay_Is(client))
	{
		SpecAfk_OnInput(client, mouse ? "mouse" : "key");
	}
}

public Action SpecAfk_OnClientCommand(int client, const char[] command, int argc)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Continue;
	}
	if (strncmp(command, "say", 3) == 0)
	{
		char text[8];
		GetCmdArg(1, text, sizeof(text));
		if (!SpecAfk_IsChat(text))
		{
			return Plugin_Continue; // `!afk` itself switches the state, right after this
		}
	}
	if (SpecAfk_Returns(s_bSpectated[client], Idle_IsAway(client), Idle_IsManual(client)))
	{
		s_bQuiet[client] = true; // idlesystem sees no commands, and the clock here had not run out yet
	}
	SpecAfk_OnInput(client, command);
	if (!Idle_IsAway(client) && SpecAfk_Holds(command))
	{
		Idle_Hold(client); // on a team idlesystem decides, and it saw no key
	}
	return Plugin_Continue;
}

public Action Timer_SpecAfk(Handle timer)
{
	float allowed = SpecAfk_Allowed();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_IsHuman(client))
		{
			SpecAfk_Check(client, allowed);
		}
	}
	return Plugin_Continue;
}

static void SpecAfk_Check(int client, float allowed)
{
	bool spectates = SpecAfk_Decides(client);
	if (spectates != s_bSpectated[client])
	{
		// Changing sides starts the time again, also when a plugin did it.
		s_bSpectated[client] = spectates;
		s_flInputAt[client] = GetEngineTime();
		strcopy(s_sInput[client], sizeof(s_sInput[]), "team");
		GetClientAbsOrigin(client, s_vCamera[client]);
		return;
	}
	float quiet = GetEngineTime() - s_flInputAt[client];
	if (!spectates)
	{
		// idlesystem says it once. It did in spectator, and they have done nothing on their team either.
		if (s_bOwed[client] && SpecAfk_IsDue(quiet, allowed))
		{
			s_bOwed[client] = false;
			if (!Idle_IsAway(client) && Idle_IsIdle(client))
			{
				Idle_SetAway(client);
			}
		}
		return;
	}
	if (SpecAfk_CameraMoved(client))
	{
		SpecAfk_OnInput(client, "camera");
		return;
	}
	if (s_bQuiet[client] || !SpecAfk_IsDue(quiet, allowed))
	{
		return;
	}
	s_bQuiet[client] = true;
	if (!Idle_IsAway(client))
	{
		LogMessage("titan-players: spectator AFK %L after %.0f s without input, idlesystem counts %d s (#3174)",
			client, quiet, IdleSys_GetIdleTime(client));
		Idle_SetAway(client);
	}
}

static bool SpecAfk_CameraMoved(int client)
{
	float at[3];
	GetClientAbsOrigin(client, at);
	bool moved = GetEntProp(client, Prop_Send, "m_iObserverMode") == SPECAFK_ROAMING
		&& GetVectorDistance(at, s_vCamera[client], true) > 1.0;
	s_vCamera[client] = at;
	return moved;
}
