// titan-mvm: a buff briefcase on the regular MvM maps (#1792).
//
// Machine Attacks maps have buff intel of their own: RED flags whose map outputs give the buff
// (ma-intel.sp, #987). Other maps have no such flags, so here the plugin brings the briefcase.
//
// While a wave runs, every titan_mvm_ma_bonus_every seconds a red briefcase with an outline lies
// at a free spot near the defenders, for titan_mvm_ma_bonus_stay seconds. The first living
// defender to walk over it takes it, and its buff runs for titan_mvm_ma_bonus_seconds:
//   self   the taker: crits
//   aura   defenders near the taker: mini-crits and speed
//   guard  defenders near the taker: less damage taken and healing
// Off on Machine Attacks maps and with titan_mvm_ma_bonus 0. One briefcase at a time: none comes
// while the supply side quest's is out, and ours goes when that quest starts. It is removed when
// the wave ends, when the round stops without a wave event and when the plugin unloads.
// The rules are in ma-bonus-pure.sp.

#define MA_BONUS_MODEL "models/flag/briefcase.mdl"
#define MA_BONUS_NAME "titan_mvm_ma_bonus"
#define MA_BONUS_SUPPLY "titan_sidequest_supply" // SQ_SUPPLY_NAME of titan-missions
#define MA_BONUS_SOUND "mvm/mvm_used_powerup.wav"
#define MA_BONUS_TICK 0.25
#define MA_BONUS_SUPPLY_TICKS 4 // look for the supply quest's briefcase once a second
#define MA_BONUS_CANDIDATES 8

static ConVar g_cvMaBonus;
static ConVar g_cvMaBonusEvery;
static ConVar g_cvMaBonusStay;
static ConVar g_cvMaBonusSeconds;
static Handle g_hMaBonusTimer;
static int g_iMaBonusCase = INVALID_ENT_REFERENCE;
static int g_iMaBonusGlow = INVALID_ENT_REFERENCE;
static int g_iMaBonusType;
static int g_iMaBonusTicks;
static bool g_bMaBonusSupply;
static float g_fMaBonusNext; // game time of the next briefcase
static float g_fMaBonusGone; // game time the lying briefcase goes

void MaBonus_Init()
{
	g_cvMaBonus = CreateConVar("titan_mvm_ma_bonus", "1", "A buff briefcase for the defenders during waves, on MvM maps other than Machine Attacks (0 off)", _, true, 0.0, true, 1.0);
	g_cvMaBonusEvery = CreateConVar("titan_mvm_ma_bonus_every", "90", "Seconds between two buff briefcases while a wave runs", _, true, 30.0, true, 600.0);
	g_cvMaBonusStay = CreateConVar("titan_mvm_ma_bonus_stay", "45", "Seconds a buff briefcase lies on the map before it goes", _, true, 10.0, true, 300.0);
	g_cvMaBonusSeconds = CreateConVar("titan_mvm_ma_bonus_seconds", "8", "Seconds the buff of a briefcase lasts", _, true, 1.0, true, 30.0);
	HookEvent("mvm_begin_wave", MaBonus_OnWaveStart, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", MaBonus_OnWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", MaBonus_OnWaveEnd, EventHookMode_PostNoCopy);
}

void MaBonus_OnMapStart()
{
	PrecacheModel(MA_BONUS_MODEL, true);
	PrecacheSound(MA_BONUS_SOUND, true);
	// The old map's timer (TIMER_FLAG_NO_MAPCHANGE) and entities are gone.
	g_hMaBonusTimer = null;
	g_iMaBonusCase = INVALID_ENT_REFERENCE;
	g_iMaBonusGlow = INVALID_ENT_REFERENCE;
	// Late load: a wave may be running already.
	if (MaBonus_WaveRuns())
	{
		MaBonus_Start();
	}
}

void MaBonus_OnPluginEnd()
{
	MaBonus_Remove();
}

/** The buff briefcase comes on this map (also said by the load line of ma-vanilla.sp). */
bool MaBonus_Here()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return g_cvMaBonus.BoolValue && !MaBonus_OwnIntel(map);
}

static bool MaBonus_WaveRuns()
{
	return FindEntityByClassname(-1, "tf_gamerules") != -1 && Mvm_Playing() && GameRules_GetRoundState() == RoundState_RoundRunning;
}

public void MaBonus_OnWaveStart(Event event, const char[] name, bool dontBroadcast)
{
	MaBonus_Start();
}

public void MaBonus_OnWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	delete g_hMaBonusTimer;
	MaBonus_Remove();
}

static void MaBonus_Start()
{
	delete g_hMaBonusTimer;
	MaBonus_Remove();
	if (!MaBonus_Here())
	{
		return;
	}
	g_iMaBonusTicks = 0;
	g_bMaBonusSupply = false;
	g_fMaBonusNext = GetGameTime() + g_cvMaBonusEvery.FloatValue;
	g_hMaBonusTimer = CreateTimer(MA_BONUS_TICK, MaBonus_Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action MaBonus_Tick(Handle timer)
{
	// Switched off, or the wave ended without its event (a mission change resets the round).
	if (!MaBonus_Here() || !MaBonus_WaveRuns())
	{
		MaBonus_Remove();
		g_hMaBonusTimer = null;
		return Plugin_Stop;
	}
	float now = GetGameTime();
	int box = EntRefToEntIndex(g_iMaBonusCase);
	bool out = box > MaxClients;
	if (g_iMaBonusTicks++ % MA_BONUS_SUPPLY_TICKS == 0)
	{
		g_bMaBonusSupply = MaBonus_SupplyOut();
	}
	switch (MaBonus_Step(out, g_bMaBonusSupply, now, g_fMaBonusNext, g_fMaBonusGone))
	{
		case MaBonusStep_Place:
		{
			// Looked up again: the quest may have started since the last look.
			g_bMaBonusSupply = MaBonus_SupplyOut();
			if (!g_bMaBonusSupply)
			{
				g_fMaBonusNext = now + MA_BONUS_RETRY; // MaBonus_SpotsFound puts it later
				MaBonus_FindSpots();
			}
		}
		case MaBonusStep_Take:
		{
			int taker = MaBonus_Taker(box);
			if (taker != 0)
			{
				MaBonus_Remove();
				MaBonus_Give(taker);
			}
		}
		case MaBonusStep_Expire:
		{
			MaBonus_Remove();
			Titan_PrintToChatAll("Nobody took the buff briefcase: it is gone.");
		}
		case MaBonusStep_Yield:
		{
			MaBonus_Remove();
		}
	}
	return Plugin_Continue;
}

static bool MaBonus_Defender(int client)
{
	return Mvm_IsDefender(client) && IsPlayerAlive(client);
}

/** The living defender standing on the briefcase, 0 none. */
static int MaBonus_Taker(int box)
{
	float at[3], pos[3];
	GetEntPropVector(box, Prop_Send, "m_vecOrigin", at);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!MaBonus_Defender(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		if (MaBonus_Touches(pos, at))
		{
			return client;
		}
	}
	return 0;
}

static void MaBonus_Give(int taker)
{
	float seconds = g_cvMaBonusSeconds.FloatValue;
	float from[3], pos[3];
	GetClientAbsOrigin(taker, from);
	int given = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!MaBonus_Defender(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		if (!MaBonus_Reaches(g_iMaBonusType, client == taker, from, pos))
		{
			continue;
		}
		given++;
		switch (g_iMaBonusType)
		{
			case MaBonus_Self:
			{
				BuffsKeep_Give(client, TFCond_CritCanteen, seconds, taker);
			}
			case MaBonus_Aura:
			{
				TF2_AddCondition(client, TFCond_Buffed, seconds, taker);
				TF2_AddCondition(client, TFCond_SpeedBuffAlly, seconds, taker);
			}
			case MaBonus_Guard:
			{
				TF2_AddCondition(client, TFCond_DefenseBuffed, seconds, taker);
				TF2_AddCondition(client, TFCond_RegenBuffed, seconds, taker);
			}
		}
	}
	EmitSoundToAll(MA_BONUS_SOUND, taker);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(taker, name, sizeof(name));
	Titan_PrintToChatAll("%s took the buff briefcase: %s for %.0f s.", name, g_sMaBonusNames[g_iMaBonusType], seconds);
	LogMessage("Buff briefcase (#1792): taken, buff %d for %.0f s, %d defenders", g_iMaBonusType, seconds, given);
}

/** A few free spots to choose from, a few tries at a time: in one frame the search held the server up (#4631). */
static void MaBonus_FindSpots()
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = MA_BONUS_CANDIDATES;
	opt.minSpacing = 256.0;
	opt.remember = false;
	opt.side = TitanSpotSide_Any;
	TitanSpots_FindSpread(opt, MaBonus_SpotsFound);
}

/** The wave may be over by now, or the supply quest's briefcase out. */
static void MaBonus_SpotsFound(int found)
{
	float spot[3];
	if (g_hMaBonusTimer != null && MaBonus_WaveRuns() && !MaBonus_SupplyOut() && MaBonus_Nearest(found, spot) && MaBonus_Spawn(spot))
	{
		g_fMaBonusNext = GetGameTime() + g_cvMaBonusEvery.FloatValue;
	}
}

/** Of the spots found, the one nearest a living defender; false when there is none. */
static bool MaBonus_Nearest(int found, float out[3])
{
	float best = -1.0, pos[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!MaBonus_Defender(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		for (int i = 0; i < found; i++)
		{
			float distance = GetVectorDistance(g_flTitanSpotsSpread[i], pos);
			if (best < 0.0 || distance < best)
			{
				best = distance;
				out = g_flTitanSpotsSpread[i];
			}
		}
	}
	return best >= 0.0;
}

/** The supply side quest of titan-missions has its briefcase out, lying or carried. */
static bool MaBonus_SupplyOut()
{
	// TF2 may keep either name for a prop made as prop_dynamic_override.
	static const char classes[][] = { "prop_dynamic_override", "prop_dynamic" };
	char name[64];
	for (int c = 0; c < sizeof(classes); c++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, classes[c])) != -1)
		{
			GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
			if (StrEqual(name, MA_BONUS_SUPPLY))
			{
				return true;
			}
		}
	}
	return false;
}

static bool MaBonus_Spawn(const float spot[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	int box = CreateEntityByName("prop_dynamic_override");
	if (box <= MaxClients)
	{
		return false;
	}
	DispatchKeyValue(box, "model", MA_BONUS_MODEL);
	DispatchKeyValue(box, "solid", "0");
	DispatchKeyValue(box, "skin", "0");
	DispatchKeyValue(box, "targetname", MA_BONUS_NAME);
	if (!DispatchSpawn(box))
	{
		RemoveEntity(box);
		return false;
	}
	float angles[3];
	angles[1] = GetRandomFloat(0.0, 360.0);
	TeleportEntity(box, spot, angles, NULL_VECTOR);
	g_iMaBonusCase = EntIndexToEntRef(box);
	int glow = CreateEntityByName("tf_glow");
	if (glow > MaxClients)
	{
		DispatchKeyValue(glow, "target", MA_BONUS_NAME);
		DispatchKeyValue(glow, "GlowColor", "255 80 80 255");
		DispatchSpawn(glow);
		AcceptEntityInput(glow, "Enable");
		g_iMaBonusGlow = EntIndexToEntRef(glow);
	}
	g_iMaBonusType = GetRandomInt(0, MaBonus_Count - 1);
	float stay = g_cvMaBonusStay.FloatValue;
	g_fMaBonusGone = GetGameTime() + stay;
	Titan_PrintToChatAll("A buff briefcase is out: %s. Walk over it within %.0f s.", g_sMaBonusNames[g_iMaBonusType], stay);
	LogMessage("Buff briefcase (#1792): out at %.0f %.0f %.0f, buff %d", spot[0], spot[1], spot[2], g_iMaBonusType);
	return true;
}

/** The briefcase goes, and the search for the next one's spot. */
static void MaBonus_Remove()
{
	TitanSpots_StopSpread();
	int entity = EntRefToEntIndex(g_iMaBonusGlow);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		RemoveEntity(entity);
	}
	entity = EntRefToEntIndex(g_iMaBonusCase);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		RemoveEntity(entity);
	}
	g_iMaBonusGlow = INVALID_ENT_REFERENCE;
	g_iMaBonusCase = INVALID_ENT_REFERENCE;
}
