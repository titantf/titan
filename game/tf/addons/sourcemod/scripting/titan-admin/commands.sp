// titan-admin: staff commands (legacy titan/admin/*, titan/function/url.sp
// sm_hiddenurl). Every action is logged with LogAction (→ admin.log).
// Spawn/supply/boss/mission/quick-challenge commands of titan/admin/command.sp
// live in their domains' plugins; `sm_reload` (reload the old monolith),
// `sm_setpitch` (titan/misc/pitch.sp, dropped) and the never-registered
// `sm_shadowban` (titan/admin/shadowban.sp) are dropped. `sm_fh` /
// `titan_force_holiday` (titan/admin/holiday.sp) belong to titan-seasonal.

void AdminCommands_Init()
{
	RegAdminCmd("sm_god", Root_God, ADMFLAG_ROOT, "sm_god <target> <0|1>");
	RegAdminCmd("sm_hiddenurl", Root_HiddenUrl, ADMFLAG_ROOT, "sm_hiddenurl <target> <url>");
	RegAdminCmd("sm_restartmap", Root_RestartMap, ADMFLAG_ROOT, "Reload the current map.");
	RegAdminCmd("sm_sc", Root_ServerCommand, ADMFLAG_ROOT, "sm_sc <command> - run a server command and show its output");
	RegAdminCmd("sm_destroy", Root_Destroy, ADMFLAG_ROOT, "Remove the entity you are looking at.");
	RegAdminCmd("sm_respawn", Admin_Respawn, ADMFLAG_GENERIC, "sm_respawn <target>");
	RegAdminCmd("sm_goto", Admin_GoTo, ADMFLAG_GENERIC, "sm_goto <name>");
	RegAdminCmd("sm_bring", Admin_Bring, ADMFLAG_GENERIC, "sm_bring <target>");
	RegAdminCmd("sm_setclass", Admin_SetClass, ADMFLAG_GENERIC, "sm_setclass <target> <class>");
	RegAdminCmd("sm_move", Admin_ChangeTeam, ADMFLAG_GENERIC, "sm_move <target> <2 spec|3 blu|4 red>");
	RegAdminCmd("sm_switch", Admin_ChangeTeam, ADMFLAG_GENERIC, "sm_move <target> <2 spec|3 blu|4 red>");
	RegAdminCmd("sm_fly", Admin_Fly, ADMFLAG_GENERIC, "Toggle noclip (not on idle/sandbox servers).");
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
		ReplyToCommand(client, "%sUsage: !god [target] <0 = off | 1 = on>", TITAN_CHAT_TAG);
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
		ReplyToCommand(client, "%sTurned %s godmode for targeted players.", TITAN_CHAT_TAG, on ? "on" : "off");
	}
	return Plugin_Handled;
}

public Action Root_HiddenUrl(int client, int args)
{
	if (args != 2)
	{
		ReplyToCommand(client, "[SM] Usage: !hiddenurl <target> <url>");
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH], url[256];
	GetCmdArg(1, pattern, sizeof(pattern));
	GetCmdArg(2, url, sizeof(url));
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_NO_BOTS, targets, sizeof(targets));
	for (int i = 0; i < count; i++)
	{
		KeyValues kv = new KeyValues("data");
		kv.SetString("title", "");
		kv.SetNum("type", MOTDPANEL_TYPE_URL);
		kv.SetString("msg", url);
		ShowVGUIPanel(targets[i], "info", kv, false);
		delete kv;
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
		ReplyToCommand(client, "%sUsage: sm_sc <command>", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" ran server command: %s", client, command);
	ServerCommandEx(output, sizeof(output), "%s", command);
	if (strlen(output) > 255)
	{
		ReplyToCommand(client, "See console for output.");
		PrintToConsole(client, "%s", output);
	}
	else if (output[0] != '\0')
	{
		ReplyToCommand(client, "%s", output);
	}
	else
	{
		ReplyToCommand(client, "No response.");
	}
	return Plugin_Handled;
}

public Action Root_Destroy(int client, int args)
{
	if (!Admin_IsHuman(client) || !IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou must be alive to destroy an entity.", TITAN_CHAT_TAG);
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
		ReplyToCommand(client, "%sInvalid entity.", TITAN_CHAT_TAG);
	}
	return Plugin_Handled;
}

public Action Admin_Respawn(int client, int args)
{
	if (args != 1)
	{
		ReplyToCommand(client, "%sUsage: !respawn <userid|name>", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH];
	GetCmdArg(1, pattern, sizeof(pattern));
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_DEAD, targets, sizeof(targets));
	for (int i = 0; i < count; i++)
	{
		TF2_RespawnPlayer(targets[i]);
		PrintToChat(targets[i], "%sAn administrator has respawned you.", TITAN_CHAT_TAG);
		LogAction(client, targets[i], "\"%L\" respawned \"%L\"", client, targets[i]);
	}
	return Plugin_Handled;
}

public Action Admin_GoTo(int client, int args)
{
	if (args < 1 || !Admin_IsHuman(client))
	{
		ReplyToCommand(client, "%sUsage: !goto <name>", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	char search[MAX_NAME_LENGTH], name[MAX_NAME_LENGTH];
	GetCmdArg(1, search, sizeof(search));
	int player = -1;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && GetClientName(i, name, sizeof(name)) && StrContains(name, search, false) != -1)
		{
			player = i;
		}
	}
	if (player == -1)
	{
		ReplyToCommand(client, "%sNo matching client was found.", TITAN_CHAT_TAG);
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
	if (args != 1 || !Admin_IsHuman(client))
	{
		ReplyToCommand(client, "%sUsage: !bring <userid|name>", TITAN_CHAT_TAG);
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
		ReplyToCommand(client, "%sUsage: !setclass \"target\" \"class\"", TITAN_CHAT_TAG);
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
		ReplyToCommand(client, "%sInvalid class \"%s\".", TITAN_CHAT_TAG, className);
		return Plugin_Handled;
	}
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_CONNECTED, targets, sizeof(targets));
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
		ReplyToCommand(client, "%sUsage: !move [target] <(spec) 2|(blue) 3|(red) 4>", TITAN_CHAT_TAG);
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
			ReplyToCommand(client, "%sUsage: !move [target] <(spec) 2|(blue) 3|(red) 4>", TITAN_CHAT_TAG);
			ReplyToCommand(client, "%sPlease provide a valid team to move the player to.", TITAN_CHAT_TAG);
			return Plugin_Handled;
		}
	}
	int targets[MAXPLAYERS];
	int count = AdminCommands_Targets(client, pattern, COMMAND_FILTER_CONNECTED, targets, sizeof(targets));
	for (int i = 0; i < count; i++)
	{
		ChangeClientTeam(targets[i], team);
		LogAction(client, targets[i], "\"%L\" moved \"%L\" to Team %s", client, targets[i], teamName);
	}
	return Plugin_Handled;
}

public Action Admin_Fly(int client, int args)
{
	char type[64];
	ConVar serverType = FindConVar("sm_servertype");
	if (serverType != null)
	{
		serverType.GetString(type, sizeof(type));
	}
	if (StrContains(type, "Idle") != -1 || StrContains(type, "Sandbox") != -1)
	{
		return Plugin_Handled;
	}
	if (!Admin_IsHuman(client) || !IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou must be alive to fly.", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	bool noclip = GetEntityMoveType(client) != MOVETYPE_NOCLIP;
	SetEntityMoveType(client, noclip ? MOVETYPE_NOCLIP : MOVETYPE_WALK);
	LogAction(client, -1, "\"%L\" has %s noclip.", client, noclip ? "enabled" : "disabled");
	return Plugin_Handled;
}
