// titan-admin: staff commands (legacy titan/admin/*, titan/function/url.sp
// sm_hiddenurl). Every action is logged with LogAction (→ admin.log).
// Spawn/supply/boss/mission/quick-challenge commands of titan/admin/command.sp
// live in their domains' plugins; `sm_reload` (reload the old monolith),
// `sm_setpitch` (titan/misc/pitch.sp, dropped) and the never-registered
// `sm_shadowban` (titan/admin/shadowban.sp) are dropped: shadow bans are given
// on titan.tf only (shadowban.sp). `sm_fh` /
// `titan_force_holiday` (titan/admin/holiday.sp) belong to titan-seasonal.

void AdminCommands_Init()
{
	RegAdminCmd("sm_god", Root_God, ADMFLAG_CHEATS, "sm_god <target> <0|1>");
	RegAdminCmd("sm_hiddenurl", Root_HiddenUrl, ADMFLAG_CHEATS, "sm_hiddenurl <target> <url>");
	RegAdminCmd("sm_restartmap", Root_RestartMap, ADMFLAG_CHANGEMAP, "Reload the current map.");
	RegAdminCmd("sm_sc", Root_ServerCommand, ADMFLAG_RCON, "sm_sc <command> - run a server command and show its output");
	RegAdminCmd("sm_destroy", Root_Destroy, ADMFLAG_CHEATS, "Remove the entity you are looking at.");
	RegAdminCmd("sm_respawn", Admin_Respawn, ADMFLAG_GENERIC, "sm_respawn <target>");
	RegAdminCmd("sm_goto", Admin_GoTo, ADMFLAG_GENERIC, "sm_goto <name>");
	RegAdminCmd("sm_bring", Admin_Bring, ADMFLAG_GENERIC, "sm_bring <target>");
	RegAdminCmd("sm_setclass", Admin_SetClass, ADMFLAG_GENERIC, "sm_setclass <target> <class>");
	RegAdminCmd("sm_move", Admin_ChangeTeam, ADMFLAG_GENERIC, "sm_move <target> <2 spec|3 blu|4 red>");
	RegAdminCmd("sm_switch", Admin_ChangeTeam, ADMFLAG_GENERIC, "sm_move <target> <2 spec|3 blu|4 red>");
	RegAdminCmd("sm_fly", Admin_Fly, ADMFLAG_GENERIC, "Toggle noclip (not on sandbox servers).");
	AddCommandListener(Listener_JumpGoTo, "sm_goto");
}

/** Targets for a command (legacy ProcessTargetString usage); 0 = replied with the error. */
static int AdminCommands_Targets(int client, const char[] pattern, int filter, int[] targets, int maxTargets)
{
	char name[MAX_TARGET_LENGTH];
	bool ml;
	int count = ProcessTargetString(pattern, client, targets, maxTargets, filter, name, sizeof(name), ml);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return 0;
	}
	return count;
}

public Action Root_God(int client, int args)
{
	if (args != 2)
	{
		ReplyToCommand(client, "%sUsage: !god [target] <0 = off | 1 = on>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH], value[8];
	GetCmdArg(1, pattern, sizeof(pattern));
	GetCmdArg(2, value, sizeof(value));
	bool on = StringToInt(value) == 1;
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_ALIVE, targets, sizeof(targets));
	for (int i = 0; i < count; i++)
	{
		SetEntProp(targets[i], Prop_Data, "m_takedamage", on ? 0 : 2, 1);
		LogAction(client, targets[i], "\"%L\" turned %s godmode for \"%L\"", client, on ? "on" : "off", targets[i]);
	}
	if (count > 0)
	{
		ReplyToCommand(client, "%sTurned %s godmode for targeted players.", TITAN_TAG_PLAIN, on ? "on" : "off");
	}
	return Plugin_Handled;
}

public Action Root_HiddenUrl(int client, int args)
{
	if (args != 2)
	{
		ReplyToCommand(client, "%sUsage: !hiddenurl <target> <url>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH], url[256];
	GetCmdArg(1, pattern, sizeof(pattern));
	GetCmdArg(2, url, sizeof(url));
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_NO_BOTS, targets, sizeof(targets));
	for (int i = 0; i < count; i++)
	{
		Titan_HiddenMOTD(targets[i], url);
		LogAction(client, targets[i], "\"%L\" opened a hidden URL for \"%L\": %s", client, targets[i], url);
	}
	return Plugin_Handled;
}

public Action Root_RestartMap(int client, int args)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogAction(client, -1, "\"%L\" restarted the map %s", client, map);
	ForceChangeLevel(map, "sm_restartmap");
	return Plugin_Handled;
}

public Action Root_ServerCommand(int client, int args)
{
	char command[256], output[1024];
	GetCmdArgString(command, sizeof(command));
	if (command[0] == '\0')
	{
		ReplyToCommand(client, "%sUsage: sm_sc <command>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" ran server command: %s", client, command);
	ServerCommandEx(output, sizeof(output), "%s", command);
	if (strlen(output) > 255)
	{
		ReplyToCommand(client, "%sSee console for output.", GetCmdReplySource() == SM_REPLY_TO_CHAT ? "\x07FFFFFF" : "");
		PrintToConsole(client, "%s", output);
	}
	else if (output[0] != '\0')
	{
		ReplyToCommand(client, "%s%s", GetCmdReplySource() == SM_REPLY_TO_CHAT ? "\x07FFFFFF" : "", output);
	}
	else
	{
		ReplyToCommand(client, "%sNo response.", GetCmdReplySource() == SM_REPLY_TO_CHAT ? "\x07C8CBC2" : "");
	}
	return Plugin_Handled;
}

public Action Root_Destroy(int client, int args)
{
	if (!Admin_IsHuman(client) || !IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou must be alive to destroy an entity.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	int target = Admin_GetAimEntity(client, 30.0);
	if (target > MaxClients && IsValidEntity(target))
	{
		LogAction(client, -1, "\"%L\" destroyed entity %d", client, target);
		AcceptEntityInput(target, "KillHierarchy");
	}
	else
	{
		ReplyToCommand(client, "%sInvalid entity.", TITAN_TAG_PLAIN);
	}
	return Plugin_Handled;
}

public Action Admin_Respawn(int client, int args)
{
	if (args != 1)
	{
		ReplyToCommand(client, "%sUsage: !respawn <userid|name>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH];
	GetCmdArg(1, pattern, sizeof(pattern));
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_DEAD, targets, sizeof(targets));
	int respawned = 0;
	for (int i = 0; i < count; i++)
	{
		TF2_RespawnPlayer(targets[i]);
		// A spectator, or a player without a class, counts as dead too and does not spawn.
		if (GetClientTeam(targets[i]) < 2 || !IsPlayerAlive(targets[i]))
		{
			continue;
		}
		respawned++;
		PrintToChat(targets[i], "%sAn administrator has respawned you.", TITAN_CHAT_TAG);
		LogAction(client, targets[i], "\"%L\" respawned \"%L\"", client, targets[i]);
	}
	if (count > 0 && respawned == 0)
	{
		ReplyToCommand(client, "%sNobody was respawned: a spectator has to join a team and pick a class first.", TITAN_TAG_PLAIN);
	}
	else if (count > 0)
	{
		ReplyToCommand(client, "%sPlayers respawned: %d.", TITAN_TAG_PLAIN, respawned);
	}
	return Plugin_Handled;
}

#define JUMP_TELEPORT_PLUGIN "disabled/jump/jse_teleport.smx" // map-cfg/jump/jump_.cfg

static bool AdminCommands_JumpTeleportRuns()
{
	Handle plugin = FindPluginByFile(JUMP_TELEPORT_PLUGIN);
	return plugin != null && GetPluginStatus(plugin) == Plugin_Running;
}

/**
 * Jump maps: `!goto` is for everybody there, jse_teleport takes a player to a jump they reached.
 * Both commands would run, so SourceMod told players that it is for admins and staff got two
 * answers. One answers now: ours for staff who name a player, else that plugin's.
 */
public Action Listener_JumpGoTo(int client, const char[] command, int args)
{
	Handle plugin = FindPluginByFile(JUMP_TELEPORT_PLUGIN);
	if (!Admin_IsHuman(client) || plugin == null || GetPluginStatus(plugin) != Plugin_Running)
	{
		return Plugin_Continue;
	}
	Function jumpGoTo = GetFunctionByName(plugin, "cmdGoto");
	if (jumpGoTo == INVALID_FUNCTION)
	{
		return Plugin_Continue;
	}
	// Only the override and the flag: that plugin's command, open to everybody, has the same name.
	if (args == 1 && CheckCommandAccess(client, "sm_goto", ADMFLAG_GENERIC, true))
	{
		Admin_GoTo(client, args);
		return Plugin_Stop;
	}
	Call_StartFunction(plugin, jumpGoTo);
	Call_PushCell(client);
	Call_PushCell(args);
	Call_Finish();
	return Plugin_Stop;
}

public Action Admin_GoTo(int client, int args)
{
	if (args < 1 || !Admin_IsHuman(client))
	{
		ReplyToCommand(client, "%sUsage: !goto <name>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char search[MAX_NAME_LENGTH];
	GetCmdArg(1, search, sizeof(search));
	int player = FindTarget(client, search, false, false); // answers when nobody or more than one player fits
	if (player == -1)
	{
		return Plugin_Handled;
	}
	if (!IsPlayerAlive(client) || !IsPlayerAlive(player))
	{
		ReplyToCommand(client, "%s%s", TITAN_TAG_PLAIN, IsPlayerAlive(client) ? "That player is dead or a spectator." : "You must be alive to go to a player.");
		return Plugin_Handled;
	}
	float origin[3];
	GetClientAbsOrigin(player, origin);
	origin[2] += 73.0;
	TeleportEntity(client, origin, NULL_VECTOR, NULL_VECTOR);
	LogAction(client, player, "\"%L\" teleported to \"%L\" - %.2f, %.2f, %.2f", client, player, origin[0], origin[1], origin[2]);
	return Plugin_Handled;
}

public bool AdminCommands_TraceWorld(int entity, int contentsMask)
{
	return entity > MaxClients;
}

public Action Admin_Bring(int client, int args)
{
	// Jump maps: jse_teleport has `!bring` too and opens its player menu when no name is given.
	if (args == 0 && Admin_IsHuman(client) && AdminCommands_JumpTeleportRuns())
	{
		return Plugin_Handled;
	}
	if (args != 1 || !Admin_IsHuman(client))
	{
		ReplyToCommand(client, "%sUsage: !bring <userid|name>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH];
	GetCmdArg(1, pattern, sizeof(pattern));
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_ALIVE, targets, sizeof(targets));
	if (count == 0)
	{
		return Plugin_Handled;
	}
	float eye[3], angles[3], point[3];
	GetClientEyePosition(client, eye);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(eye, angles, MASK_SOLID, RayType_Infinite, AdminCommands_TraceWorld);
	bool hit = TR_DidHit(trace);
	if (hit)
	{
		TR_GetEndPosition(point, trace);
	}
	delete trace;
	if (!hit)
	{
		ReplyToCommand(client, "%sLook at a floor or a wall: that is where the player goes.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	point[2] += 4.0;
	for (int i = 0; i < count; i++)
	{
		TeleportEntity(targets[i], point, NULL_VECTOR, NULL_VECTOR);
		LogAction(client, targets[i], "\"%L\" brought \"%L\" to %.2f, %.2f, %.2f", client, targets[i], point[0], point[1], point[2]);
	}
	return Plugin_Handled;
}

public Action Admin_SetClass(int client, int args)
{
	if (args != 2)
	{
		ReplyToCommand(client, "%sUsage: !setclass \"target\" \"class\"", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH], className[16];
	GetCmdArg(1, pattern, sizeof(pattern));
	GetCmdArg(2, className, sizeof(className));
	TFClassType class = TF2_GetClass(className);
	if (StrEqual(className, "demo", false))
	{
		class = TFClass_DemoMan;
	}
	if (class == TFClass_Unknown)
	{
		ReplyToCommand(client, "%sInvalid class \"%s\".", TITAN_TAG_PLAIN, className);
		return Plugin_Handled;
	}
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, 0, targets, sizeof(targets));
	for (int i = 0; i < count; i++)
	{
		int target = targets[i];
		TF2_SetPlayerClass(target, class);
		if (IsPlayerAlive(target))
		{
			SetEntityHealth(target, 25);
			TF2_RegeneratePlayer(target);
			int weapon = GetPlayerWeaponSlot(target, TFWeaponSlot_Primary);
			if (weapon != -1)
			{
				SetEntPropEnt(target, Prop_Send, "m_hActiveWeapon", weapon);
			}
		}
		LogAction(client, target, "\"%L\" set class of \"%L\" to %s", client, target, className);
	}
	return Plugin_Handled;
}

public Action Admin_ChangeTeam(int client, int args)
{
	if (args != 2)
	{
		ReplyToCommand(client, "%sUsage: !move [target] <(spec) 2|(blue) 3|(red) 4>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH], arg[8];
	GetCmdArg(1, pattern, sizeof(pattern));
	GetCmdArg(2, arg, sizeof(arg));
	int team;
	char teamName[8];
	switch (StringToInt(arg))
	{
		case 2:
		{
			team = 1;
			strcopy(teamName, sizeof(teamName), "SPEC");
		}
		case 3:
		{
			team = 3;
			strcopy(teamName, sizeof(teamName), "BLU");
		}
		case 4:
		{
			team = 2;
			strcopy(teamName, sizeof(teamName), "RED");
		}
		default:
		{
			ReplyToCommand(client, "%sUsage: !move [target] <(spec) 2|(blue) 3|(red) 4>", TITAN_TAG_PLAIN);
			ReplyToCommand(client, "%sPlease provide a valid team to move the player to.", TITAN_TAG_PLAIN);
			return Plugin_Handled;
		}
	}
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, 0, targets, sizeof(targets));
	int room = team == 1 ? AdminCommands_SpectatorRoom() : -1;
	int left = 0;
	for (int i = 0; i < count; i++)
	{
		if (room >= 0 && !IsFakeClient(targets[i]) && GetClientTeam(targets[i]) > 1)
		{
			if (room == 0)
			{
				left++;
				continue;
			}
			room--;
		}
		ChangeClientTeam(targets[i], team);
		LogAction(client, targets[i], "\"%L\" moved \"%L\" to Team %s", client, targets[i], teamName);
	}
	if (left > 0)
	{
		ReplyToCommand(client, "%sNot moved: %d. This MvM server has no room for more spectators and would kick them.", TITAN_TAG_PLAIN, left);
	}
	return Plugin_Handled;
}

/**
 * How many more players fit in spectator, -1 for no limit. In MvM sigsegv puts every spectator above
 * sig_mvm_spectator_max_players back on RED and kicks who does not fit there (titantf/titan#4330).
 */
static int AdminCommands_SpectatorRoom()
{
	ConVar limit = FindConVar("sig_mvm_spectator_max_players");
	if (limit == null || limit.IntValue < 0 || !Titan_IsMvM())
	{
		return -1;
	}
	int room = limit.IntValue;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && GetClientTeam(i) <= 1)
		{
			room--;
		}
	}
	return room > 0 ? room : 0;
}

public Action Admin_Fly(int client, int args)
{
	char type[64];
	ConVar serverType = FindConVar("sm_servertype");
	if (serverType != null)
	{
		serverType.GetString(type, sizeof(type));
	}
	if (StrContains(type, "Sandbox") != -1)
	{
		ReplyToCommand(client, "%sFlying is off on this server.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!Admin_IsHuman(client) || !IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou must be alive to fly.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	bool noclip = GetEntityMoveType(client) != MOVETYPE_NOCLIP;
	SetEntityMoveType(client, noclip ? MOVETYPE_NOCLIP : MOVETYPE_WALK);
	LogAction(client, -1, "\"%L\" has %s noclip.", client, noclip ? "enabled" : "disabled");
	return Plugin_Handled;
}
