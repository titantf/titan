// titan-plus: Titan+ target HUD colour (legacy titan/hud.sp
// Command_TargetHudColor, §16 rows 211–212). Stored as
// `gameSettings.targetHudColor` through `plus.set {field:"hudColor"}`;
// titan-hud reads `plus.targetHudColor` to draw the level and target HUDs.

void HudColor_Init()
{
	RegConsoleCmd("sm_th", Command_TargetHudColor, "Set your Titan+ target HUD colour (hex)");
	RegConsoleCmd("sm_targethud", Command_TargetHudColor, "Set your Titan+ target HUD colour (hex)");
	RegConsoleCmd("sm_hudcolor", Command_TargetHudColor, "Set your Titan+ target HUD colour (hex)");
}

public Action Command_TargetHudColor(int client, int args)
{
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	char hex[PLUS_HEX_MAX];
	GetCmdArgString(hex, sizeof(hex));
	TrimString(hex);
	if (!Plus_IsHex(hex))
	{
		Plus_Reply(client, "The hex value you have provided is invalid.");
		return Plugin_Handled;
	}
	if (!Plus_SetString(client, "hudColor", hex, "targetHudColor"))
	{
		Plus_Reply(client, "Your target hud color could not be saved right now.");
		return Plugin_Handled;
	}
	strcopy(g_Plus[client].hudColor, sizeof(PlusState::hudColor), hex);
	Plus_Reply(client, "Your target hud color has been updated.");
	return Plugin_Handled;
}
