// titan-mvm: wave start (legacy titan/gamemode/mvm.sp MvM_WaveStart): the
// "Wave N of M" / "Final Wave" announcement for players with
// `waveNotifications`, the map vote at the final wave, and holiday bomb
// models (April Fools / Halloween / Christmas, not on Attack on Teufort).

static const char g_sFlagAprilFools[][] = { "models/props_lakeside_event/bomb_temp.mdl" };
static const char g_sFlagHalloween[][] = { "models/props_halloween/jackolantern_02.mdl" };
static const char g_sFlagChristmas[][] = { "models/items/gift_festive.mdl" };

void Wave_Init()
{
	HookEvent("mvm_begin_wave", Event_WaveStart);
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
		if (last)
		{
			ServerCommand("sm_mapvote");
		}
		int fg[4] = { 255, 255, 255, 255 };
		int fx[4] = { 0, 0, 0, 0 };
		SetHudTextParamsEx(-1.0, -1.0, 5.0, fg, fx, 2, 0.5, 0.2, 0.3);
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Mvm_IsHuman(client) && g_bWaveNotifications[client])
			{
				if (last)
				{
					ShowHudText(client, -1, "Final Wave");
				}
				else
				{
					ShowHudText(client, -1, "Wave %d of %d", wave, total);
				}
			}
		}
	}
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "item_teamflag")) != -1)
	{
		Wave_FlagModel(entity);
	}
}

void Wave_FlagModel(int entity)
{
	if (Mvm_IsAOT() || !(g_bAprilFools || g_bHalloween || g_bChristmas))
	{
		return;
	}
	char model[PLATFORM_MAX_PATH];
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
	}
	PrecacheModel(model, true);
	SetEntityModel(entity, model);
	SetEntPropFloat(entity, Prop_Send, "m_flModelScale", 3.0);
}
