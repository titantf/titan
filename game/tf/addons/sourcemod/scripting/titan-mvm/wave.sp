// titan-mvm: wave start (legacy titan/gamemode/mvm.sp MvM_WaveStart): the
// "Wave N of M" / "Final Wave" announcement for players with
// `waveNotifications`, the map vote at the final wave (once per mission, not at
// each retry of it), and holiday bomb
// models (April Fools / Halloween / Christmas, not on Attack on Teufort) on the
// robots' bomb only. In Fast mode (fast.sp, #1150) the announcement says so.

static const char g_sFlagAprilFools[][] = { "models/props_lakeside_event/bomb_temp.mdl" };
static const char g_sFlagHalloween[][] = { "models/props_halloween/jackolantern_02.mdl" };
// The Christmas gift is the stock Smissmas pickup gift: its origin is at its
// base, so it rests on the ground where the bomb lies. gift_festive.mdl has its
// origin in its middle, and at 3x it sank about 34 units into the floor (#866).
static const char g_sFlagChristmas[][] = { "models/items/tf_gift.mdl" };
// 2x: about 57 units wide and 42 high, close to the stock bomb (22 x 55 x 30).
static const float FLAG_SCALE_CHRISTMAS = 2.0;

static bool g_bWaveMapAsked; // the players of this mission have had their map vote

void Wave_Init()
{
	HookEvent("mvm_begin_wave", Event_WaveStart);
	HookEventEx("mvm_reset_stats", Event_WaveReset, EventHookMode_PostNoCopy);
}

void Wave_OnMapStart()
{
	g_bWaveMapAsked = false;
}

/** Another mission, or this one from the start. */
public void Event_WaveReset(Event event, const char[] name, bool dontBroadcast)
{
	if (!CashCarry_Jumping())
	{
		g_bWaveMapAsked = false;
	}
}

public void Event_WaveStart(Event event, const char[] name, bool dontBroadcast)
{
	Novus_OnWaveStart();
	if (!Mvm_Playing())
	{
		return;
	}
	Scale_Announce();
	if (!Mvm_IsSpecial())
	{
		int wave = Mvm_CurrentWave();
		int total = Mvm_TotalWaves();
		bool last = wave == total;
		if (last && !g_bWaveMapAsked)
		{
			g_bWaveMapAsked = true;
			ServerCommand("sm_mapvote");
		}
		int fg[4] = { 255, 255, 255, 255 };
		int fx[4] = { 0, 0, 0, 0 };
		SetHudTextParamsEx(-1.0, TITAN_HUD_NEWS_Y, 5.0, fg, fx, 2, 0.5, 0.2, 0.3);
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Mvm_IsHuman(client) && g_bWaveNotifications[client])
			{
				if (last)
				{
					ShowHudText(client, -1, "Final Wave%s", Fast_On() ? "\nFast mode" : "");
				}
				else
				{
					ShowHudText(client, -1, "Wave %d of %d%s", wave, total, Fast_On() ? "\nFast mode" : "");
				}
			}
		}
	}
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "item_teamflag")) != -1)
	{
		// Only the robots' bomb (a BLU flag). Machine Attacks maps also have RED
		// item_teamflags, the humans' buff intel: the gift model and its bounds
		// stopped humans picking those up (#987).
		if (GetEntProp(entity, Prop_Send, "m_iTeamNum") == view_as<int>(TFTeam_Blue))
		{
			Wave_FlagModel(entity);
		}
	}
}

void Wave_FlagModel(int entity)
{
	if (Mvm_IsAOT() || !(g_bAprilFools || g_bHalloween || g_bChristmas))
	{
		return;
	}
	char model[PLATFORM_MAX_PATH];
	float scale = 3.0;
	if (g_bAprilFools)
	{
		strcopy(model, sizeof(model), g_sFlagAprilFools[GetRandomInt(0, sizeof(g_sFlagAprilFools) - 1)]);
	}
	if (g_bHalloween)
	{
		strcopy(model, sizeof(model), g_sFlagHalloween[GetRandomInt(0, sizeof(g_sFlagHalloween) - 1)]);
	}
	if (g_bChristmas)
	{
		strcopy(model, sizeof(model), g_sFlagChristmas[GetRandomInt(0, sizeof(g_sFlagChristmas) - 1)]);
		scale = FLAG_SCALE_CHRISTMAS;
	}
	PrecacheModel(model, true);
	SetEntityModel(entity, model);
	SetEntPropFloat(entity, Prop_Send, "m_flModelScale", scale);
}
