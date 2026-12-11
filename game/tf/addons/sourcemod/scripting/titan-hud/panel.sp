// titan-hud: the right side panel (legacy titan/panel.sp Timer_RightPanel,
// a KeyHintText redrawn every second while a round is active).
//
// The legacy panel read every module's globals (team contract, job, supply
// faucets, reanimators, pinned challenges). Those owners now contribute lines
// through the FROZEN natives of include/titan/hud.inc; titan-hud only draws
// what it owns itself (the MvM "stuck" hint and the spectator list, setting
// `spectators`: 0 off, 1 list, 2 count) and orders everything by
// (order, owner). Lines are refreshed by their owners from
// TitanHud_OnPanelRefresh, fired right before each redraw.

// PanelLine, Panel_Find, Panel_Compare and the composition are in pure.sp.
#define PANEL_HINT_LEN   255     // KeyHintText user message limit
#define ORDER_STUCK      0

ArrayList g_hPanel[MAXPLAYERS + 1];
bool g_bPanelShown[MAXPLAYERS + 1];

void Panel_ClearClient(int client)
{
	delete g_hPanel[client];
	g_bPanelShown[client] = false;
}

ArrayList Panel_Lines(int client)
{
	if (g_hPanel[client] == null)
	{
		g_hPanel[client] = new ArrayList(sizeof(PanelLine));
	}
	return g_hPanel[client];
}

// native void TitanHud_SetPanelLine(int client, const char[] owner, int order, const char[] text);
public any Native_SetPanelLine(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client <= 0 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client))
	{
		return 0;
	}
	PanelLine line;
	GetNativeString(2, line.owner, sizeof(line.owner));
	line.order = GetNativeCell(3);
	GetNativeString(4, line.text, sizeof(line.text));
	ArrayList lines = Panel_Lines(client);
	int index = Panel_Find(lines, line.owner, line.order);
	if (index == -1)
	{
		lines.PushArray(line, sizeof(line));
	}
	else
	{
		lines.SetArray(index, line, sizeof(line));
	}
	return 0;
}

// native void TitanHud_ClearPanel(int client, const char[] owner);
public any Native_ClearPanel(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client <= 0 || client > MaxClients || g_hPanel[client] == null)
	{
		return 0;
	}
	char owner[PANEL_MAX_OWNER];
	GetNativeString(2, owner, sizeof(owner));
	PanelLine line;
	for (int i = g_hPanel[client].Length - 1; i >= 0; i--)
	{
		g_hPanel[client].GetArray(i, line, sizeof(line));
		if (StrEqual(line.owner, owner))
		{
			g_hPanel[client].Erase(i);
		}
	}
	return 0;
}

/** Legacy g_bIsRoundActive minus the modes that hid the panel (bowling, gun game, BR, SCP). */
bool Panel_Visible()
{
	if (Hud_MapContains("bowl_") || Hud_MapContains("gg_") || Hud_MapContains("br_") || Hud_ServerTypeContains("SCP"))
	{
		return false;
	}
	RoundState state = GameRules_GetRoundState();
	return state == RoundState_RoundRunning || state == RoundState_Stalemate;
}

public Action Timer_RightPanel(Handle timer)
{
	if (!Panel_Visible())
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Hud_IsHuman(client) && Hud_NotInScore(client))
		{
			Panel_Draw(client);
		}
	}
	return Plugin_Continue;
}

void Panel_Draw(int client)
{
	Call_StartForward(g_hOnPanelRefresh);
	Call_PushCell(client);
	Call_Finish();

	char text[PANEL_MAX_TEXT * 2];
	text[0] = '\0';
	if (GetClientTeam(client) <= 1 && GameRules_GetProp("m_bPlayingMannVsMachine") != 0)
	{
		StrCat(text, sizeof(text), "If you are unable to join RED (stuck),\ntype !red in chat.\n \n");
	}

	char spectators[256];
	Panel_Spectators(client, spectators, sizeof(spectators));
	Panel_AppendLines(g_hPanel[client], spectators, text, sizeof(text));

	if (text[0] == '\0' && !g_bPanelShown[client])
	{
		return;
	}
	text[PANEL_HINT_LEN - 1] = '\0';
	g_bPanelShown[client] = text[0] != '\0';
	Handle msg = StartMessageOne("KeyHintText", client);
	BfWriteByte(msg, 1);
	BfWriteString(msg, text);
	EndMessage();
}

/** Spectators of the client (alive) or of the client's spectate target (legacy, staff hidden). */
void Panel_Spectators(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	int mode = g_Cache[client].spectators;
	if (mode <= 0)
	{
		return;
	}
	int watched = client;
	bool alive = IsPlayerAlive(client);
	if (!alive)
	{
		int specMode = GetEntProp(client, Prop_Send, "m_iObserverMode");
		if (specMode != 4 && specMode != 5)
		{
			return;
		}
		watched = GetEntPropEnt(client, Prop_Send, "m_hObserverTarget");
		if (watched <= 0 || watched > MaxClients || !IsClientInGame(watched))
		{
			return;
		}
	}
	char names[192];
	names[0] = '\0';
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Hud_IsHuman(i) || !IsClientObserver(i))
		{
			continue;
		}
		int specMode = GetEntProp(i, Prop_Send, "m_iObserverMode");
		if ((specMode != 4 && specMode != 5) || GetEntPropEnt(i, Prop_Send, "m_hObserverTarget") != watched)
		{
			continue;
		}
		if (CheckCommandAccess(i, "generic_admin", ADMFLAG_GENERIC, false))
		{
			continue;
		}
		Format(names, sizeof(names), "%s%N\n", names, i);
		count++;
	}
	Panel_FormatSpectators(count, names, alive, mode, out, maxlen);
}
