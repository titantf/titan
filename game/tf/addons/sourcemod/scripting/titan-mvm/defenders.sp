// titan-mvm: more than six defenders (`titan_mvm_defenders`, 6 to 10). A port
// of FlaminSarge's "[TF2] 10vM (Ten Mann vs Machine)" 1.0b, which the old
// titan MvM servers ran for years. Above 6 on an MvM map: sv_visiblemaxplayers
// is held at the defender count, and a human who picks RED (or auto) while
// RED already has six or more humans joins spectator as usual (so TF2 sets
// their mission money) and is moved to RED one frame later. TF2 refuses a
// seventh defender, so for that one move the extra RED players are shown as
// BLU, then put back. At 6 the plugin changes nothing.

#define MVM_STOCK_DEFENDERS 6

ConVar g_cvDefenders;
ConVar g_cvVisibleMax;
bool g_bDefendersMvM;
bool g_bHoldingVisible;
char g_sVisibleMaxBefore[16];

void Defenders_Init()
{
	g_cvDefenders = CreateConVar("titan_mvm_defenders", "6", "Most human defenders (RED) on MvM maps, 6 to 10. Above 6 it also holds sv_visiblemaxplayers at this value.", _, true, 6.0, true, 10.0);
	g_cvDefenders.AddChangeHook(Defenders_OnSettingChanged);
	g_cvVisibleMax = FindConVar("sv_visiblemaxplayers");
	if (g_cvVisibleMax != null)
	{
		g_cvVisibleMax.AddChangeHook(Defenders_OnVisibleChanged);
	}
	AddCommandListener(Defenders_OnJoinTeam, "jointeam");
	AddCommandListener(Defenders_OnJoinTeam, "autoteam");
	Defenders_OnMapStart();
}

/** The map has MvM logic (like 10vM: tf_logic_mann_vs_machine, not the map name). */
void Defenders_OnMapStart()
{
	g_bDefendersMvM = FindEntityByClassname(-1, "tf_logic_mann_vs_machine") != -1;
	Defenders_Apply();
}

void Defenders_OnPluginEnd()
{
	Defenders_Release();
}

int Defenders_Max()
{
	return g_bDefendersMvM ? g_cvDefenders.IntValue : MVM_STOCK_DEFENDERS;
}

void Defenders_Apply()
{
	if (Defenders_Max() <= MVM_STOCK_DEFENDERS)
	{
		Defenders_Release();
		return;
	}
	if (g_cvVisibleMax == null)
	{
		return;
	}
	if (!g_bHoldingVisible)
	{
		g_cvVisibleMax.GetString(g_sVisibleMaxBefore, sizeof(g_sVisibleMaxBefore));
		g_bHoldingVisible = true;
	}
	g_cvVisibleMax.IntValue = Defenders_Max();
}

/** Give sv_visiblemaxplayers back the value it had before it was held. */
void Defenders_Release()
{
	if (!g_bHoldingVisible)
	{
		return;
	}
	g_bHoldingVisible = false;
	if (g_cvVisibleMax != null)
	{
		g_cvVisibleMax.SetString(g_sVisibleMaxBefore);
	}
}

void Defenders_OnSettingChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Defenders_Apply();
}

void Defenders_OnVisibleChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (g_bHoldingVisible && StringToInt(newValue) != Defenders_Max())
	{
		convar.IntValue = Defenders_Max();
	}
}

bool Defenders_IsPlayer(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsClientSourceTV(client) && !IsClientReplay(client);
}

/** Players on RED (humans only in MvM; SourceTV and replay never count). */
int Defenders_RedCount()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Defenders_IsPlayer(i) && GetClientTeam(i) == view_as<int>(TFTeam_Red))
		{
			count++;
		}
	}
	return count;
}

Action Defenders_OnJoinTeam(int client, const char[] command, int argc)
{
	if (Defenders_Max() <= MVM_STOCK_DEFENDERS || !Defenders_IsPlayer(client) || IsFakeClient(client))
	{
		return Plugin_Continue;
	}
	int red = Defenders_RedCount();
	// Under six TF2 lets them in itself; at the defender count nobody more joins.
	if (red < MVM_STOCK_DEFENDERS || red >= Defenders_Max() || GetClientTeam(client) == view_as<int>(TFTeam_Red))
	{
		return Plugin_Continue;
	}
	char team[16];
	if (argc > 0)
	{
		GetCmdArg(1, team, sizeof(team));
	}
	bool spectator = StrEqual(team, "spectator", false);
	if (StrEqual(command, "autoteam", false) || StrEqual(team, "auto", false) || StrEqual(team, "red", false)
		|| (spectator && GetClientTeam(client) == view_as<int>(TFTeam_Unassigned)))
	{
		// Let the command put them in spectator first (TF2 sets their mission money there).
		CreateTimer(0.0, Defenders_TimerToRed, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Continue;
}

Action Defenders_TimerToRed(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Defenders_IsPlayer(client) && Defenders_Max() > MVM_STOCK_DEFENDERS && Defenders_RedCount() < Defenders_Max())
	{
		Defenders_MoveToRed(client);
	}
	return Plugin_Stop;
}

/** 10vM TurnToRed: show RED as five players for one ChangeClientTeam, then put them back. */
void Defenders_MoveToRed(int client)
{
	if (GetClientTeam(client) == view_as<int>(TFTeam_Red))
	{
		return;
	}
	int[] red = new int[MaxClients];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && GetClientTeam(i) == view_as<int>(TFTeam_Red))
		{
			red[count++] = i;
		}
	}
	int hide = count - (MVM_STOCK_DEFENDERS - 1);
	for (int i = 0; i < hide; i++)
	{
		SetEntProp(red[i], Prop_Send, "m_iTeamNum", view_as<int>(TFTeam_Blue));
	}
	ChangeClientTeam(client, view_as<int>(TFTeam_Red));
	for (int i = 0; i < hide; i++)
	{
		SetEntProp(red[i], Prop_Send, "m_iTeamNum", view_as<int>(TFTeam_Red));
	}
	if (GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass") == view_as<int>(TFClass_Unknown))
	{
		ShowVGUIPanel(client, "class_red");
	}
}
