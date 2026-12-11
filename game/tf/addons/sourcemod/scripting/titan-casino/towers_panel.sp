// titan-casino towers: the panels. The live tower (redrawn every second while
// no request is in flight; keys 7/8/9 pick a staircase, 0 claims), the short
// "mined" notice and the game-over tower with every revealed bomb.

#define TOWERS_THREE_COLUMNS "     1              2              3"

static Handle s_hTowerHud;

void Towers_OnMapStart()
{
	s_hTowerHud = CreateTimer(1.0, Timer_TowerHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/**
 * "TOWERS / $<stake> <state> / <levelLabel> <level>" and the column numbers.
 * The two-column header differs between the live and game-over panels (legacy
 * padding), so the caller passes it.
 */
static void Towers_FormatTitle(int client, const char[] state, const char[] levelLabel, const char[] twoColumns, char[] out, int maxlen)
{
	char money[24];
	Casino_Money(g_TowerRun[client].stakeCents, money, sizeof(money));
	Format(out, maxlen, "TOWERS\n$%s %s\n \n%s %d\n \n%s", money, state, levelLabel, g_TowerRun[client].cleared + 1,
		g_TowerRun[client].columns == 2 ? twoColumns : TOWERS_THREE_COLUMNS);
}

/** One row of the tower: amounts on unknown rows, XXXX where bombs were revealed. */
static void Towers_FormatRow(int client, int row, char[] out, int maxlen)
{
	int amount = Towers_Payout(g_TowerRun[client].stakeCents, g_TowerRun[client].multipliers[row]);
	char money[24], cell[32];
	Casino_Money(amount, money, sizeof(money));
	out[0] = '\0';
	for (int c = 1; c <= g_TowerRun[client].columns; c++)
	{
		if (g_TowerRun[client].bombMask[row] & (1 << (c - 1)))
		{
			strcopy(cell, sizeof(cell), "[XXXX]");
		}
		else
		{
			Format(cell, sizeof(cell), "[$%s]", money);
		}
		Format(out, maxlen, "%s%s%s", out, c > 1 ? "     " : "", cell);
	}
}

/** Every row, top first; `markCurrent` points at the row being climbed. */
static void Towers_DrawRows(Panel panel, int client, bool markCurrent)
{
	char line[160];
	for (int row = g_TowerRun[client].totalRows - 1; row >= 0; row--)
	{
		Towers_FormatRow(client, row, line, sizeof(line));
		if (markCurrent && row == g_TowerRun[client].cleared)
		{
			Format(line, sizeof(line), "► %s", line);
		}
		panel.DrawText(line);
	}
}

/** Invisible items that push the next item onto the wanted key. */
static void Towers_DrawSpacers(Panel panel, int count)
{
	for (int i = 0; i < count; i++)
	{
		panel.DrawItem("", ITEMDRAW_NOTEXT);
	}
}

void Towers_ShowPanel(int client)
{
	if (!g_TowerRun[client].playing)
	{
		return;
	}
	char title[160];
	Towers_FormatTitle(client, "WAGERED", "Level", "      1                 2       ", title, sizeof(title));
	Panel panel = new Panel();
	panel.SetTitle(title);
	Towers_DrawRows(panel, client, true);
	Towers_DrawSpacers(panel, 6);
	panel.DrawText(" \n   Use Staircase");
	int style = g_TowerRun[client].pending ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT;
	panel.DrawItem("      1", style);
	if (g_TowerRun[client].columns == 2)
	{
		panel.DrawItem("     2\n \n", style);
		Towers_DrawSpacers(panel, 1);
	}
	else
	{
		panel.DrawItem("     2", style);
		panel.DrawItem("     3\n \n", style);
	}
	char claim[64], payout[24];
	Casino_Money(Towers_CurrentPayout(client), payout, sizeof(payout));
	Format(claim, sizeof(claim), "Claim $%s\n \n", payout);
	panel.DrawItem(claim, style);
	panel.Send(client, Towers_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Towers_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !g_TowerRun[client].playing || g_TowerRun[client].pending)
	{
		return 0;
	}
	if (key >= 7 && key <= 9)
	{
		int column = key - 6;
		if (column <= g_TowerRun[client].columns)
		{
			Towers_Emit(client, TITAN_EV_CASINO_TOWERS_STEP, TITAN_EV_CASINO_TOWERS_STEP_FLAGS, column);
		}
	}
	else if (key == 10)
	{
		Towers_Emit(client, TITAN_EV_CASINO_TOWERS_CASHOUT, TITAN_EV_CASINO_TOWERS_CASHOUT_FLAGS, 0);
	}
	return 0;
}

public Action Timer_TowerHud(Handle timer)
{
	if (timer != s_hTowerHud)
	{
		return Plugin_Stop;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i) && g_TowerRun[i].playing && !g_TowerRun[i].pending)
		{
			Towers_ShowPanel(i);
		}
	}
	return Plugin_Continue;
}

void Towers_ShowSuccess(int client, int payoutCents)
{
	char text[96], money[24];
	Casino_Money(payoutCents, money, sizeof(money));
	Format(text, sizeof(text), "You have successfully mined $%s.", money);
	Panel panel = new Panel();
	panel.DrawItem(text, ITEMDRAW_RAWLINE);
	panel.Send(client, Towers_IgnoreHandler, 2);
	delete panel;
	Casino_SoundFrom(client, CASINO_SND_CHEER);
}

public int Towers_IgnoreHandler(Menu menu, MenuAction action, int client, int key)
{
	return 0;
}

void Towers_ShowGameOver(int client)
{
	char title[160];
	Towers_FormatTitle(client, "LOST", "Lost at Level", "      1                 2         ", title, sizeof(title));
	Panel panel = new Panel();
	panel.SetTitle(title);
	Towers_DrawRows(panel, client, false);
	Towers_DrawSpacers(panel, 9);
	panel.DrawText(" \n \n");
	panel.DrawItem("GAME OVER");
	panel.Send(client, Towers_IgnoreHandler, MENU_TIME_FOREVER);
	delete panel;
}
