// titan-robotweapons: how the custom weapons in a player's hands wear down, and
// their side panel line (hold.sp has the robot weapon they took, loadout.sp the
// ones of their Titan loadout, copies.sp the wear the inventory saves, #1599). A
// shot or a hit costs 1 durability (at most one per ROBOTHOLD_USE_GAP seconds, so
// a minigun or flamethrower does not burn through it), and holding it out costs 1
// every ROBOTHOLD_ACTIVE_SECONDS. While it is in the player's hands the side
// panel (titan-hud) shows its TF2 wear name and the durability left; chat warns
// at 25% and 10%. At zero it breaks. A Legend's weapon from the loadout
// (maxDurability 0) does none of this.

#define ROBOTHOLD_USE_GAP         0.25
#define ROBOTHOLD_ACTIVE_SECONDS  5
#define ROBOTHOLD_PANEL_OWNER     "robotweapon"
#define ROBOTHOLD_PANEL_ORDER     150

static float s_fLastUse[MAXPLAYERS + 1];
static int s_iActiveSeconds[MAXPLAYERS + 1];
/* The weapon whose line is in the player's side panel (RobotWeapons_Which) + 1, 0 = none. */
static int s_iPanel[MAXPLAYERS + 1];

void Hold_WearStart()
{
	CreateTimer(1.0, Timer_RobotHoldSecond, _, TIMER_REPEAT);
}

/** The player just took the weapon: the time held out counts from now. */
void Hold_StartWear(int client)
{
	s_iActiveSeconds[client] = 0;
}

/** The player's custom weapon `which` (RobotWeapons_Which) wears by `amount`. */
static void Wear_By(int client, int which, int amount)
{
	if (which == ROBOTWEAPON_HELD)
	{
		Wear_Item(client, g_Held[client], amount);
	}
	else
	{
		Wear_Item(client, g_Given[client * ROBOTLOADOUT_SLOTS + which], amount);
	}
}

/** The weapon wears by `amount`; it breaks at zero. */
static void Wear_Item(int client, RobotWeaponItem item, int amount)
{
	if (item.maxDurability <= 0 || item.durability <= 0)
	{
		return; // it never wears, or it breaks in the next frame
	}
	int before = RobotWeapon_Percent(item.durability, item.maxDurability);
	item.durability = Copies_Wear(client, item, amount);
	if (item.durability <= 0)
	{
		// Not now: a shot or a hit can be what wore it out, and TF2 is still
		// firing the weapon. Taking it away mid-shot leaves it with no owner,
		// and the server crashes in CTFWeaponBase::GetSpreadAngles.
		item.durability = 0;
		RequestFrame(Hold_BreakFrame, GetClientUserId(client));
		return;
	}
	int after = RobotWeapon_Percent(item.durability, item.maxDurability);
	int warning = RobotWeapon_WarningCrossed(before, after);
	if (warning != 0)
	{
		Titan_PrintPlain(client, "\x05%s\x01 is at \x07FF6060%d%%\x01 durability%s%s", item.title, after,
			warning == ROBOTWEAPON_WARN_CRITICAL ? " and about to break!" : ".",
			Copies_IsSaved(client, item.copy) ? " When it breaks, it leaves your Titan inventory." : "");
	}
	if (after != before)
	{
		Hold_Panel(client);
	}
}

/** Use (a shot or a hit) wears the weapon, at most once per ROBOTHOLD_USE_GAP. */
static void Wear_Use(int client, int which)
{
	float now = GetGameTime();
	if (now - s_fLastUse[client] >= ROBOTHOLD_USE_GAP)
	{
		s_fLastUse[client] = now;
		Wear_By(client, which, 1);
	}
}

/** The frame after the last use: the shot is over, so the weapon can go. */
public void Hold_BreakFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (!RobotWeapons_IsHuman(client))
	{
		return;
	}
	if (Hold_IsBreaking(client))
	{
		Hold_Break(client);
	}
	Loadout_BreakWorn(client);
}

public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	int which = RobotWeapons_Which(client, weapon);
	if (which != -1)
	{
		Wear_Use(client, which);
	}
	return Plugin_Continue;
}

public void Hold_OnPlayerHurt(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int which = attacker == GetClientOfUserId(event.GetInt("userid")) ? -1 : RobotWeapons_Out(attacker);
	if (which != -1)
	{
		Wear_Use(attacker, which);
	}
}

/** Holding it out wears it too: 1 every ROBOTHOLD_ACTIVE_SECONDS. The panel follows what is in the hands. */
public Action Timer_RobotHoldSecond(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		RobotWeaponItem item;
		int which = Wear_Out(client, item);
		if (which + 1 != s_iPanel[client])
		{
			Hold_Panel(client);
		}
		if (which != -1 && ++s_iActiveSeconds[client] >= ROBOTHOLD_ACTIVE_SECONDS)
		{
			s_iActiveSeconds[client] = 0;
			Wear_By(client, which, 1);
		}
	}
	return Plugin_Continue;
}

/** The custom weapon in the player's hands when it is one that wears (RobotWeapons_Which), else -1. */
static int Wear_Out(int client, RobotWeaponItem item)
{
	int which = RobotWeapons_Out(client);
	return which != -1 && RobotWeapons_Get(client, which, item) != -1 && item.maxDurability > 0 ? which : -1;
}

/** The side panel line: the weapon, its wear and the durability left, only while it is in the player's hands (#1348). */
void Hold_Panel(int client)
{
	if (!g_bHud)
	{
		return;
	}
	RobotWeaponItem item;
	int which = Wear_Out(client, item);
	if (which == -1)
	{
		Hold_ClearPanel(client);
		return;
	}
	int percent = RobotWeapon_Percent(item.durability, item.maxDurability);
	char wear[16], text[160];
	RobotWeapon_WearName(percent, wear, sizeof(wear));
	Format(text, sizeof(text), "%s\n%s · %d%% durability\n \n", item.title, wear, percent);
	TitanHud_SetPanelLine(client, ROBOTHOLD_PANEL_OWNER, ROBOTHOLD_PANEL_ORDER, text);
	s_iPanel[client] = which + 1;
}

void Hold_ClearPanel(int client)
{
	if (s_iPanel[client] != 0 && g_bHud && client > 0 && IsClientInGame(client))
	{
		TitanHud_ClearPanel(client, ROBOTHOLD_PANEL_OWNER);
	}
	s_iPanel[client] = 0;
}

public void TitanHud_OnPanelRefresh(int client)
{
	Hold_Panel(client);
}
