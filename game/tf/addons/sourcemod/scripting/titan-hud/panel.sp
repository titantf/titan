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
//
// That is Manual mode. On Auto (setting `sidePanel`, #1419) offers.sp orders the
// same blocks by itself: live events first, then the closest to complete. In
// both modes contracts, quests and challenges show only while tracked.
//
// A panel that does not fit rotates through its pages or shows what fits, as
// the player chose (settings `panelMode` and `panelInterval`, #1413).

// PanelLine, Panel_Find and Panel_Compare are in pure.sp, the pages in pages.sp.
#define PANEL_HINT_LEN   255     // KeyHintText user message limit
#define PANEL_PERF_EVERY 60.0    // seconds between "side" perf lines per player

ArrayList g_hPanel[MAXPLAYERS + 1];
bool g_bPanelShown[MAXPLAYERS + 1];
float g_fPanelPerfAt[MAXPLAYERS + 1];
PanelTurn g_PanelTurn[MAXPLAYERS + 1];
ArrayList g_hPanelSeen[MAXPLAYERS + 1];   // PanelSeen: progress of the tracked blocks

void Panel_ClearClient(int client)
{
	delete g_hPanel[client];
	delete g_hPanelSeen[client];
	PanelTurn turn;
	g_PanelTurn[client] = turn;
	Offers_ClearClient(client);
	g_bPanelShown[client] = false;
	g_fPanelPerfAt[client] = 0.0;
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

/**
 * Legacy g_bIsRoundActive minus the modes that hid the panel (bowling, gun game, BR, SCP).
 * An idle server only borrows such a map (bowl_alley_rc1, #1814), so its panel stays.
 */
bool Panel_Visible()
{
	if (!Hud_ServerTypeContains("Idle")
		&& (Titan_MapStarts("bowl_") || Titan_MapStarts("gg_") || Titan_MapStarts("br_") || Hud_ServerTypeContains("SCP")))
	{
		return false;
	}
	RoundState state = GameRules_GetRoundState();
	// MvM: also before a wave, for its best times and star times (#1653).
	return state == RoundState_RoundRunning || state == RoundState_Stalemate
		|| (state == RoundState_BetweenRounds && GameRules_GetProp("m_bPlayingMannVsMachine") != 0);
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
			float started = GetEngineTime();
			Panel_Draw(client);
			// Drawn every second from the owners' memory (refresh forward included):
			// sampled once a minute per player so the perf log stays readable (#41).
			if (g_fPanelPerfAt[client] <= 0.0 || started - g_fPanelPerfAt[client] >= PANEL_PERF_EVERY)
			{
				g_fPanelPerfAt[client] = started;
				TitanPerf_Log("side", "cache", started);
			}
		}
	}
	return Plugin_Continue;
}

void Panel_Draw(int client)
{
	bool automatic = g_Cache[client].panelAuto;
	if (automatic)
	{
		Offers_Begin(client);
	}
	Call_StartForward(g_hOnPanelRefresh);
	Call_PushCell(client);
	Call_Finish();

	bool stuck = GetClientTeam(client) <= 1 && GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
	char spectators[256];
	Panel_Spectators(client, spectators, sizeof(spectators));
	ArrayList blocks = new ArrayList(sizeof(PanelBlock));
	if (automatic)
	{
		Offers_Blocks(client, spectators, blocks);
	}
	else
	{
		Panel_BuildBlocks(g_hPanel[client], spectators, blocks);
	}

	char text[PANEL_MAX_PAGE];
	if (g_Cache[client].panelMode == PANEL_MODE_ALL)
	{
		Panel_ShowAll(blocks, stuck, text, sizeof(text));
	}
	else
	{
		ArrayList pages = new ArrayList(sizeof(PanelPage));
		Panel_Layout(blocks, stuck, pages);
		if (pages.Length > 0)
		{
			if (g_hPanelSeen[client] == null)
			{
				g_hPanelSeen[client] = new ArrayList(sizeof(PanelSeen));
			}
			int page = Panel_Turn(blocks, pages, g_PanelTurn[client], g_hPanelSeen[client], GetEngineTime(), g_Cache[client].panelInterval);
			Panel_PageText(blocks, pages, page, text, sizeof(text));
		}
		delete pages;
	}
	delete blocks;

	if (text[0] == '\0' && !g_bPanelShown[client])
	{
		return;
	}
	// The client reads %...% in a key hint as a key bind and prints
	// "< NOT BOUND >" for anything else, so "40%" is spelt out (#1283); a
	// "%" left over or half a UTF-8 character draws a stray glyph (#1307).
	// The pages already are safe and short enough: this only guards the limit.
	Titan_HintSafe(text, sizeof(text));
	Panel_Clip(text, PANEL_HINT_LEN);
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
		// Staff are not listed: admins have b, moderators only o (docs/game/STAFF-SYNC.md).
		if (CheckCommandAccess(i, "generic_admin", ADMFLAG_GENERIC, false) || (GetUserFlagBits(i) & ADMFLAG_CUSTOM1) != 0)
		{
			continue;
		}
		Format(names, sizeof(names), "%s%N\n", names, i);
		count++;
	}
	Panel_FormatSpectators(count, names, alive, mode, out, maxlen);
}
