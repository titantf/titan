// titan-mapshot: the render client. It joins as a spectator in the free
// camera (TF2's OBS_MODE_ROAMING, 7: TF2 has OBS_MODE_POI before it), the
// plugin moves its eye to each view and reports back where it really looks:
// the angles come from the client's own commands, so a matching answer means
// the client took the view.

#define CLIENT_TEAM_SPECTATOR 1
#define CLIENT_OBS_ROAMING    7

/** Viewport panels that would cover a screenshot (MOTD, map info, team and class menus). */
static const char g_sClientPanels[][] = {
	"info",
	"mapinfo",
	"team",
	"class_red",
	"class_blue",
	"specmenu",
	"specgui",
	"scores",
};

/** The client of the userid in command argument `arg`; 0 (and an ERROR line) when it is not a human in game. */
int Client_FromArg(int arg)
{
	char text[16];
	GetCmdArg(arg, text, sizeof(text));
	int client = GetClientOfUserId(StringToInt(text));
	if (client <= 0 || !IsClientInGame(client) || IsFakeClient(client))
	{
		ReplyToCommand(0, "MAPSHOT ERROR no render client with userid %s", text);
		return 0;
	}
	return client;
}

public Action Command_Client(int args)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			ReplyToCommand(0, "MAPSHOT CLIENT %d %s", GetClientUserId(client), map);
			return Plugin_Handled;
		}
	}
	ReplyToCommand(0, "MAPSHOT CLIENT none %s", map);
	return Plugin_Handled;
}

public Action Command_Prepare(int args)
{
	int client = Client_FromArg(1);
	if (client == 0)
	{
		return Plugin_Handled;
	}
	if (GetClientTeam(client) != CLIENT_TEAM_SPECTATOR)
	{
		ChangeClientTeam(client, CLIENT_TEAM_SPECTATOR);
	}
	for (int i = 0; i < sizeof(g_sClientPanels); i++)
	{
		ShowVGUIPanel(client, g_sClientPanels[i], null, false);
	}
	// The game's own handler: it checks the mode and tells the client.
	FakeClientCommand(client, "spec_mode %d", CLIENT_OBS_ROAMING);
	ReplyToCommand(0, "MAPSHOT PREPARED %d", GetClientUserId(client));
	return Plugin_Handled;
}

public Action Command_Place(int args)
{
	if (args != 8)
	{
		ReplyToCommand(0, "MAPSHOT ERROR usage: sm_mapshot_place <userid> <x> <y> <z> <pitch> <yaw> <roll> <fov>");
		return Plugin_Handled;
	}
	int client = Client_FromArg(1);
	if (client == 0)
	{
		return Plugin_Handled;
	}
	float values[7];
	char text[32];
	for (int i = 0; i < 7; i++)
	{
		GetCmdArg(i + 2, text, sizeof(text));
		values[i] = StringToFloat(text);
	}
	// Teleport moves the origin; the eye sits at the client's view offset above it.
	float eye[3], origin[3], dest[3];
	GetClientEyePosition(client, eye);
	GetClientAbsOrigin(client, origin);
	for (int k = 0; k < 3; k++)
	{
		dest[k] = values[k] - (eye[k] - origin[k]);
	}
	float angles[3];
	angles[0] = values[3];
	angles[1] = values[4];
	angles[2] = values[5];
	float still[3];
	TeleportEntity(client, dest, angles, still);
	int fov = RoundToNearest(values[6]);
	SetEntProp(client, Prop_Send, "m_iFOV", fov);
	SetEntProp(client, Prop_Send, "m_iFOVStart", fov);
	SetEntPropFloat(client, Prop_Send, "m_flFOVTime", GetGameTime());
	if (HasEntProp(client, Prop_Send, "m_flFOVRate"))
	{
		SetEntPropFloat(client, Prop_Send, "m_flFOVRate", 0.0);
	}
	ReplyToCommand(0, "MAPSHOT PLACED %d", GetClientUserId(client));
	return Plugin_Handled;
}

public Action Command_Where(int args)
{
	int client = Client_FromArg(1);
	if (client == 0)
	{
		return Plugin_Handled;
	}
	float eye[3], angles[3];
	GetClientEyePosition(client, eye);
	GetClientEyeAngles(client, angles);
	ReplyToCommand(0, "MAPSHOT WHERE %.1f %.1f %.1f %.2f %.2f %.2f %d %d %d",
		eye[0], eye[1], eye[2], angles[0], angles[1], angles[2],
		GetEntProp(client, Prop_Send, "m_iFOV"),
		GetEntProp(client, Prop_Send, "m_iObserverMode"),
		GetClientTeam(client));
	return Plugin_Handled;
}
