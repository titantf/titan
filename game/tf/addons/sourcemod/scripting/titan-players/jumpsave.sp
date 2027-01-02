// titan-players: a player's saved position on Jump maps (titantf/titan#3541).
//
// `!save` keeps the spot a player stands on and `!tele` brings them back to it.
// One position per account, map, team and class, in one file a map on this
// server (data/titan-jump/<map>.txt), so it is still there after a reconnect and
// when the map comes back. The jumpmode plugin has `!jm_saveloc`, which forgets.
// A player's positions of a map count as used each time they play that map;
// those not used for JUMPSAVE_KEEP_DAYS go at the start of a Jump map.
//
// `sm_tele` belongs to sm_dev_cmds (root admins, any map), so it is not
// registered here: on a Jump map a `!tele` without words is answered first.
// A server without that plugin gets the command at the first Jump map.

#define JUMPSAVE_KEEP_DAYS 180
#define JUMPSAVE_FOLDER "data/titan-jump"
#define JUMPSAVE_WRITE_DELAY 5.0   // seconds: many saves at once are one write

static KeyValues s_JumpSpots;                     // this map's file: account > "team-class" > at, look
static char s_sJumpFile[PLATFORM_MAX_PATH];
static bool s_bJumpUnwritten;
static bool s_bJumpSeen[MAXPLAYERS + 1];          // had the line about !save on this map

void JumpSave_Init()
{
	RegConsoleCmd("sm_save", Command_JumpSave, "Jump maps: save your position. !tele brings you back to it");
	AddCommandListener(Listener_JumpTele, "sm_tele");
	HookEvent("player_spawn", Event_JumpSpawn, EventHookMode_Post);
}

void JumpSave_OnMapStart()
{
	JumpSave_Write(); // what the last map still had to write
	delete s_JumpSpots;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_bJumpSeen[client] = false;
	}
	char file[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH];
	GetCurrentMap(file, sizeof(file));
	GetMapDisplayName(file, map, sizeof(map));
	if (StrContains(map, "jump_", false) != 0)
	{
		return;
	}
	if (!CommandExists("sm_tele"))
	{
		RegConsoleCmd("sm_tele", Command_JumpTele, "Jump maps: go back to your saved position");
	}
	char folder[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, folder, sizeof(folder), JUMPSAVE_FOLDER);
	if (!DirExists(folder) && !CreateDirectory(folder, 509)) // 0775
	{
		LogError("Jump positions: could not make the folder %s", folder);
	}
	int oldest = GetTime() - JUMPSAVE_KEEP_DAYS * 86400;
	JumpSave_DropOldFiles(folder, oldest);
	FormatEx(s_sJumpFile, sizeof(s_sJumpFile), "%s/%s.txt", folder, map);
	s_JumpSpots = new KeyValues("jump");
	if (FileExists(s_sJumpFile) && !s_JumpSpots.ImportFromFile(s_sJumpFile))
	{
		LogError("Jump positions: could not read %s", s_sJumpFile);
	}
	JumpSave_DropOldPlayers(oldest);
	LogMessage("Jump map: !save and !tele are on, positions are kept %d days", JUMPSAVE_KEEP_DAYS);
}

void JumpSave_OnDisconnect(int client)
{
	s_bJumpSeen[client] = false;
}

/** Files of maps that nobody played with a saved position since `oldest`. */
static void JumpSave_DropOldFiles(const char[] folder, int oldest)
{
	DirectoryListing dir = DirExists(folder) ? OpenDirectory(folder) : null;
	if (dir == null)
	{
		return;
	}
	char name[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	FileType type;
	while (dir.GetNext(name, sizeof(name), type))
	{
		int end = strlen(name) - 4;
		if (type != FileType_File || end < 1 || !StrEqual(name[end], ".txt"))
		{
			continue;
		}
		FormatEx(path, sizeof(path), "%s/%s", folder, name);
		int changed = GetFileTime(path, FileTime_LastChange);
		if (changed > 0 && changed < oldest)
		{
			DeleteFile(path);
		}
	}
	delete dir;
}

/** Players who were not on this map since `oldest`. */
static void JumpSave_DropOldPlayers(int oldest)
{
	s_JumpSpots.Rewind();
	bool more = s_JumpSpots.GotoFirstSubKey();
	while (more)
	{
		if (s_JumpSpots.GetNum("used") < oldest)
		{
			more = s_JumpSpots.DeleteThis() == 1;
			JumpSave_WriteSoon();
		}
		else
		{
			more = s_JumpSpots.GotoNextKey();
		}
	}
	s_JumpSpots.Rewind();
}

static void JumpSave_WriteSoon()
{
	if (!s_bJumpUnwritten)
	{
		s_bJumpUnwritten = true;
		CreateTimer(JUMPSAVE_WRITE_DELAY, Timer_JumpWrite);
	}
}

public Action Timer_JumpWrite(Handle timer)
{
	JumpSave_Write();
	return Plugin_Stop;
}

static void JumpSave_Write()
{
	if (!s_bJumpUnwritten || s_JumpSpots == null)
	{
		return;
	}
	s_bJumpUnwritten = false;
	s_JumpSpots.Rewind();
	if (!s_JumpSpots.ExportToFile(s_sJumpFile))
	{
		LogError("Jump positions: could not write %s", s_sJumpFile);
	}
}

public void Event_JumpSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	char steam[32], slot[8];
	if (s_JumpSpots == null || !Players_IsHuman(client) || s_bJumpSeen[client]
		|| !JumpSave_Slot(client, slot, sizeof(slot)) || !GetClientAuthId(client, AuthId_SteamID64, steam, sizeof(steam)))
	{
		return;
	}
	// One line a visit: where they can go back to, or that a position can be kept.
	s_bJumpSeen[client] = true;
	s_JumpSpots.Rewind();
	bool here = false;
	if (s_JumpSpots.JumpToKey(steam))
	{
		s_JumpSpots.SetNum("used", GetTime());
		here = s_JumpSpots.JumpToKey(slot);
		JumpSave_WriteSoon();
	}
	s_JumpSpots.Rewind();
	if (here)
	{
		Titan_PrintPlain(client, "You have a saved position here. Type !tele to go to it.");
	}
	else
	{
		Titan_PrintPlain(client, "Type !save to keep your position on this map and !tele to go back to it, also after you leave.");
	}
}

/** The name of the position for the team and class a living player has now. */
static bool JumpSave_Slot(int client, char[] slot, int maxlen)
{
	int team = GetClientTeam(client);
	int class = view_as<int>(TF2_GetPlayerClass(client));
	FormatEx(slot, maxlen, "%d-%d", team, class);
	return IsPlayerAlive(client) && team >= 2 && team <= 3 && class >= 1 && class <= 9;
}

public Action Command_JumpSave(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (s_JumpSpots == null)
	{
		Players_Reply(client, "Positions can only be saved on Jump maps.");
		return Plugin_Handled;
	}
	char steam[32], slot[8];
	if (!JumpSave_Slot(client, slot, sizeof(slot)))
	{
		Players_Reply(client, "You must be alive to save your position.");
		return Plugin_Handled;
	}
	// In the air a way back would skip the jump, and a crouching player could come back stuck in a ceiling.
	if (!(GetEntityFlags(client) & FL_ONGROUND) || (GetEntityFlags(client) & FL_DUCKING) || GetEntityMoveType(client) == MOVETYPE_NOCLIP)
	{
		Players_Reply(client, "Stand on the ground, not crouched, to save your position.");
		return Plugin_Handled;
	}
	if (!GetClientAuthId(client, AuthId_SteamID64, steam, sizeof(steam)))
	{
		Players_Reply(client, "Your position could not be saved. Try again in a moment.");
		return Plugin_Handled;
	}
	float at[3], look[3];
	GetClientAbsOrigin(client, at);
	GetClientEyeAngles(client, look);
	look[2] = 0.0;
	s_JumpSpots.Rewind();
	s_JumpSpots.JumpToKey(steam, true);
	s_JumpSpots.SetNum("used", GetTime());
	s_JumpSpots.JumpToKey(slot, true);
	s_JumpSpots.SetVector("at", at);
	s_JumpSpots.SetVector("look", look);
	s_JumpSpots.Rewind();
	JumpSave_WriteSoon();
	Players_Reply(client, "Position saved for this team and class. Type !tele to go back to it, also after you leave.");
	return Plugin_Handled;
}

/** Only on a server without sm_dev_cmds; on a Jump map the listener has answered already. */
public Action Command_JumpTele(int client, int args)
{
	if (Players_IsHuman(client))
	{
		Players_Reply(client, s_JumpSpots != null ? "Type !tele alone to go back to your saved position." : "Saved positions are on Jump maps only.");
	}
	return Plugin_Handled;
}

public Action Listener_JumpTele(int client, const char[] command, int args)
{
	if (s_JumpSpots == null || args > 0 || !Players_IsHuman(client))
	{
		return Plugin_Continue;
	}
	char steam[32], slot[8];
	if (!JumpSave_Slot(client, slot, sizeof(slot)))
	{
		Players_Reply(client, "You must be alive to go to your saved position.");
		return Plugin_Stop;
	}
	float at[3], look[3];
	s_JumpSpots.Rewind();
	bool here = GetClientAuthId(client, AuthId_SteamID64, steam, sizeof(steam)) && s_JumpSpots.JumpToKey(steam) && s_JumpSpots.JumpToKey(slot);
	if (here)
	{
		s_JumpSpots.GetVector("at", at);
		s_JumpSpots.GetVector("look", look);
	}
	s_JumpSpots.Rewind();
	if (!here)
	{
		Players_Reply(client, "You have no saved position here for this team and class. Type !save to keep one.");
		return Plugin_Stop;
	}
	TeleportEntity(client, at, look, view_as<float>({ 0.0, 0.0, 0.0 }));
	return Plugin_Stop;
}
