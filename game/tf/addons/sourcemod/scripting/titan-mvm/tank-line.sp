// titan-mvm: a new tank's health, in chat for everyone (#1694) and in the HUD of players with
// `tankNotifications`. Both come from one read, TANK_LINE_DELAY after the spawn, when every scaling
// is done (TF2's multiplier, scale-x1000.sp), so they never differ. Tanks that spawn together share
// one line, and a tank that is gone by then is left out. Works for every tank_boss: mvm_ maps with
// and without TF2x1000, Machine Attacks and Attack on Teufort. Chat only speaks of tanks in a
// running wave: some maps hold a tank as a prop before it. The team contract's rogue Tank is no
// tank_boss and has its own line (titan-missions/sidequest-tank.sp). Rules: tank-line-pure.sp.

enum struct TankSpawn
{
	int ref;
	float at; // game time
}

static ArrayList s_hTankLine; // tanks not said yet, oldest first; each has a timer running

/** A tank spawned (Hook_TankSpawn). */
void TankLine_OnTank(int tank)
{
	if (s_hTankLine == null)
	{
		s_hTankLine = new ArrayList(sizeof(TankSpawn));
	}
	TankSpawn spawn;
	spawn.ref = EntIndexToEntRef(tank);
	spawn.at = GetGameTime();
	s_hTankLine.PushArray(spawn, sizeof(spawn));
	CreateTimer(TANK_LINE_DELAY, Timer_TankLine, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** The timers stop with the map, and the next one starts its clock again. */
void TankLine_OnMapEnd()
{
	delete s_hTankLine;
}

public Action Timer_TankLine(Handle timer)
{
	int waiting = s_hTankLine == null ? 0 : s_hTankLine.Length;
	if (waiting == 0)
	{
		return Plugin_Stop; // an earlier timer said them all
	}
	float now = GetGameTime();
	TankSpawn spawn;
	TankSpawn newest;
	s_hTankLine.GetArray(0, spawn, sizeof(spawn));
	s_hTankLine.GetArray(waiting - 1, newest, sizeof(newest));
	if (TankLine_Waits(spawn.at, newest.at, now))
	{
		return Plugin_Stop; // the newest tank's own timer says them all
	}
	int count = 0;
	int low = 0;
	int high = 0;
	char tanks[768];
	while (s_hTankLine.Length > 0)
	{
		s_hTankLine.GetArray(0, spawn, sizeof(spawn));
		if (!TankLine_Settled(spawn.at, now))
		{
			break;
		}
		s_hTankLine.Erase(0);
		TankLine_Read(EntRefToEntIndex(spawn.ref), count, low, high, tanks, sizeof(tanks));
	}
	if (count > 0)
	{
		TankLine_Say(count, low, high, tanks);
	}
	return Plugin_Stop;
}

/** Puts a tank on the line, and its number next to its real health in the log text. */
static void TankLine_Read(int tank, int &count, int &low, int &high, char[] tanks, int maxlen)
{
	if (tank <= MaxClients || !IsValidEntity(tank))
	{
		return;
	}
	int health = GetEntProp(tank, Prop_Data, "m_iHealth");
	int most = GetEntProp(tank, Prop_Data, "m_iMaxHealth");
	if (health <= 0)
	{
		return;
	}
	int number = TankLine_Number(health, most);
	char text[128];
	FormatEx(text, sizeof(text), "%stank %d said %d, m_iHealth %d, m_iMaxHealth %d", count == 0 ? "" : "; ", tank, number, health, most);
	StrCat(tanks, maxlen, text);
	TankLine_Add(number, count, low, high);
}

static void TankLine_Say(int count, int low, int high, const char[] tanks)
{
	char line[192];
	TankLine_Hud(count, low, high, line, sizeof(line));
	int fg[4] = { 255, 255, 255, 255 };
	int fx[4] = { 0, 0, 0, 0 };
	SetHudTextParamsEx(-1.0, TITAN_HUD_TANK_Y, 5.0, fg, fx, 2, 0.5, 0.2, 0.3);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && g_bTankNotifications[client])
		{
			ShowHudText(client, -1, "%s", line);
		}
	}
	if (!(Mvm_Playing() || Mvm_IsMvM()) || GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return;
	}
	TankLine_Chat(count, low, high, TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT, line, sizeof(line));
	Titan_PrintPlainAll("%s", line);
	TankLine_Chat(count, low, high, "", "", line, sizeof(line));
	LogMessage("MvM tank line \"%s\": %s", line, tanks);
}
