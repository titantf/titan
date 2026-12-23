// titan-robotweapons: how a held robot weapon wears down, and its side panel line
// (hold.sp has the weapon itself). A shot or a hit costs 1 durability (at most one
// per ROBOTHOLD_USE_GAP seconds, so a minigun or flamethrower does not burn
// through it), and holding it out costs 1 every ROBOTHOLD_ACTIVE_SECONDS. While it
// is in the player's hands the side panel (titan-hud) shows its TF2 wear name and
// the durability left; chat warns at 25% and 10%. At zero it breaks.

#define ROBOTHOLD_USE_GAP         0.25
#define ROBOTHOLD_ACTIVE_SECONDS  5
#define ROBOTHOLD_PANEL_OWNER     "robotweapon"
#define ROBOTHOLD_PANEL_ORDER     150

static float s_fLastUse[MAXPLAYERS + 1];
static int s_iActiveSeconds[MAXPLAYERS + 1];
/* The weapon's line is in the player's side panel. */
static bool s_bPanel[MAXPLAYERS + 1];

void Hold_WearStart()
{
	CreateTimer(1.0, Timer_RobotHoldSecond, _, TIMER_REPEAT);
}

/** The player just took the weapon: the time held out counts from now. */
void Hold_StartWear(int client)
{
	s_iActiveSeconds[client] = 0;
}

/** The weapon wears by `amount`; it breaks at zero. */
static void Hold_Wear(int client, int amount)
{
	int before = RobotWeapon_Percent(g_Held[client].durability, g_Held[client].maxDurability);
	g_Held[client].durability -= amount;
	if (g_Held[client].durability <= 0)
	{
		// Not now: a shot or a hit can be what wore it out, and TF2 is still
		// firing the weapon. Taking it away mid-shot leaves it with no owner,
		// and the server crashes in CTFWeaponBase::GetSpreadAngles.
		g_Held[client].durability = 0;
		RequestFrame(Hold_BreakFrame, GetClientUserId(client));
		return;
	}
	int after = RobotWeapon_Percent(g_Held[client].durability, g_Held[client].maxDurability);
	int warning = RobotWeapon_WarningCrossed(before, after);
	if (warning != 0)
	{
		Titan_PrintPlain(client, "\x05%s\x01 is at \x07FF6060%d%%\x01 durability%s", g_Held[client].title, after,
			warning == ROBOTWEAPON_WARN_CRITICAL ? " and about to break!" : ".");
	}
	if (after != before)
	{
		Hold_Panel(client);
	}
}

/** Use (a shot or a hit) wears the weapon, at most once per ROBOTHOLD_USE_GAP. */
static void Hold_Use(int client)
{
	float now = GetGameTime();
	if (now - s_fLastUse[client] >= ROBOTHOLD_USE_GAP)
	{
		s_fLastUse[client] = now;
		Hold_Wear(client, 1);
	}
}

/** The frame after the last use: the shot is over, so the weapon can go. */
public void Hold_BreakFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (Hold_Has(client) && g_Held[client].durability <= 0)
	{
		Hold_Break(client);
	}
}

public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	if (Hold_Has(client) && weapon == EntRefToEntIndex(g_iHeldWeapon[client]))
	{
		Hold_Use(client);
	}
	return Plugin_Continue;
}

public void Hold_OnPlayerHurt(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (Hold_Has(attacker) && attacker != GetClientOfUserId(event.GetInt("userid")) && Hold_ActiveWeapon(attacker) != -1)
	{
		Hold_Use(attacker);
	}
}

/** Holding it out wears it too: 1 every ROBOTHOLD_ACTIVE_SECONDS. The panel follows what is in the hands. */
public Action Timer_RobotHoldSecond(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Hold_Has(client))
		{
			continue;
		}
		bool out = Hold_ActiveWeapon(client) != -1;
		if (out != s_bPanel[client])
		{
			Hold_Panel(client);
		}
		if (out && ++s_iActiveSeconds[client] >= ROBOTHOLD_ACTIVE_SECONDS)
		{
			s_iActiveSeconds[client] = 0;
			Hold_Wear(client, 1);
		}
	}
	return Plugin_Continue;
}

/** The side panel line: the weapon, its wear and the durability left, only while it is in the player's hands (#1348). */
void Hold_Panel(int client)
{
	if (!g_bHud)
	{
		return;
	}
	if (!Hold_Has(client) || Hold_ActiveWeapon(client) == -1)
	{
		Hold_ClearPanel(client);
		return;
	}
	int percent = RobotWeapon_Percent(g_Held[client].durability, g_Held[client].maxDurability);
	char wear[16], text[160];
	RobotWeapon_WearName(percent, wear, sizeof(wear));
	Format(text, sizeof(text), "%s\n%s · %d%% durability\n \n", g_Held[client].title, wear, percent);
	TitanHud_SetPanelLine(client, ROBOTHOLD_PANEL_OWNER, ROBOTHOLD_PANEL_ORDER, text);
	s_bPanel[client] = true;
}

void Hold_ClearPanel(int client)
{
	if (s_bPanel[client] && g_bHud && client > 0 && IsClientInGame(client))
	{
		TitanHud_ClearPanel(client, ROBOTHOLD_PANEL_OWNER);
	}
	s_bPanel[client] = false;
}

public void TitanHud_OnPanelRefresh(int client)
{
	Hold_Panel(client);
}
