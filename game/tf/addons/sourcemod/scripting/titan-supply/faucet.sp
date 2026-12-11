// Supply faucets (legacy titan/loot/supply/faucet.sp). The SERVER rolls the
// faucet tier (GET /supply/faucet returns a roll ticket); breaking the faucet
// ([RELOAD], tier time) reports economy.loot {kind:"faucet", rollId, role} for
// the looter and every team mate, and the server pays the tier's XP (special
// tiers: looter 2×). No ticket (API down) means no faucet.

#define FAUCET_ROLL_LEN 32

int g_iFaucetTier[TITAN_ENTITY_SLOTS];
int g_iFaucetTimeleft[TITAN_ENTITY_SLOTS];
float g_flFaucetLootSeconds[TITAN_ENTITY_SLOTS];
bool g_bFaucetSpecial[TITAN_ENTITY_SLOTS];
char g_sFaucetRoll[TITAN_ENTITY_SLOTS][FAUCET_ROLL_LEN];
char g_sFaucetName[TITAN_ENTITY_SLOTS][16];

void Faucet_Precache()
{
	for (int i = 0; i < FAUCET_TIER_COUNT; i++)
	{
		PrecacheModel(g_sFaucetModel[i]);
	}
	PrecacheSound("player/taunt_table_flip_bubbly_pot_water.wav");
	PrecacheSound("weapons/gas_can_explode.wav");
	PrecacheSound("misc/hologram_start.wav");
}

void Faucet_Schedule()
{
	CreateTimer(GetRandomFloat(1200.0, 1800.0), Timer_SpawnFaucet, 0, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** `forced`: 0 = timer (needs players + 1/5 roll), 1 = admin (any tier), 2+ = admin forced tier (forced - 2). */
public Action Timer_SpawnFaucet(Handle timer, any forced)
{
	if (Util_IsFarmMode())
	{
		return Plugin_Stop;
	}
	if (forced == 0 && Titan_CountPlayers() < MINPLAYERS_SPECIALSPAWN)
	{
		return Plugin_Continue;
	}
	if (!Util_IsRoundActive())
	{
		CreateTimer(15.0, Timer_SpawnFaucet, forced, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Continue;
	}
	if (forced == 0 && GetRandomInt(1, 5) != 1)
	{
		return Plugin_Continue;
	}
	Faucet_RequestRoll(g_flPosFaucet, forced >= 2 ? forced - 2 : -1);
	return Plugin_Continue;
}

/** Ask the server for a roll ticket, then spawn at `pos`. */
void Faucet_RequestRoll(const float pos[3], int tier)
{
	if (!g_bApi)
	{
		LogMessage("[titan-supply] faucet skipped: titan-api not loaded");
		return;
	}
	DataPack pack = new DataPack();
	pack.WriteFloat(pos[0]);
	pack.WriteFloat(pos[1]);
	pack.WriteFloat(pos[2]);
	StringMap query = null;
	if (tier >= 0)
	{
		query = new StringMap();
		char value[8];
		IntToString(tier, value, sizeof(value));
		query.SetString("tier", value);
	}
	TitanAPI_Get("/supply/faucet", query, OnFaucetRoll, pack);
	delete query;
}

public void OnFaucetRoll(int status, JSON body, const char[] error, DataPack pack)
{
	float pos[3];
	pack.Reset();
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	delete pack;
	if (status != 200 || body == null)
	{
		LogMessage("[titan-supply] faucet roll unavailable (status %d %s)", status, error);
		return;
	}
	JSONObject roll = view_as<JSONObject>(body);
	int tier = roll.GetInt("tier");
	if (tier < 0 || tier >= FAUCET_TIER_COUNT)
	{
		return;
	}
	char rollId[FAUCET_ROLL_LEN], name[16];
	roll.GetString("rollId", rollId, sizeof(rollId));
	roll.GetString("name", name, sizeof(name));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	// lootSeconds comes from the local tier table: ripext cannot read integral JSON numbers as floats.
	Faucet_Create(pos, tier, rollId, name, g_flFaucetLootTime[tier], roll.GetBool("special"));
}

void Faucet_Create(const float origin[3], int tier, const char[] rollId, const char[] tierName, float lootSeconds, bool special)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	PrintCenterTextAll("A supply faucet has spawned. Locate it before it vanishes!");
	float pos[3], ang[3];
	pos = origin;
	ang[1] = GetRandomFloat(0.0, 360.0);
	Util_CreatePushAway(pos, 2.0);
	Titan_CreateParticleAt("merasmus_spawn", pos, 2.0);
	if (!special)
	{
		PrintToChatAll("\x07FFF4A3Loot the supply faucet for your team and every member in your team will receive the XP reward.");
	}
	pos[2] += g_flFaucetOffset[tier];

	int parent = CreateEntityByName("prop_physics_override");
	if (!Titan_IsValidEnt(parent))
	{
		return;
	}
	char name[64];
	Format(name, sizeof(name), "RareSpawn_SupplyFaucet_%d", parent);
	DispatchKeyValue(parent, "targetname", name);
	DispatchKeyValueVector(parent, "origin", pos);
	DispatchKeyValueVector(parent, "angles", ang);
	DispatchKeyValue(parent, "model", g_sFaucetModel[tier]);
	DispatchKeyValue(parent, "modelscale", g_sFaucetScale[tier]);
	DispatchKeyValue(parent, "massScale", "10000.0");
	DispatchSpawn(parent);
	SetEntityRenderMode(parent, RENDER_TRANSCOLOR);
	SetEntityRenderColor(parent, 0, 0, 0, 0);

	int faucet = CreateEntityByName("prop_dynamic_override");
	if (!Titan_IsValidEnt(faucet))
	{
		AcceptEntityInput(parent, "Kill");
		return;
	}
	DispatchKeyValue(faucet, "targetname", "RareSpawn_SupplyFaucet");
	DispatchKeyValueVector(faucet, "origin", pos);
	DispatchKeyValueVector(faucet, "angles", ang);
	DispatchKeyValue(faucet, "solid", "2");
	DispatchKeyValue(faucet, "model", g_sFaucetModel[tier]);
	DispatchKeyValue(faucet, "modelscale", g_sFaucetScale[tier]);
	SetEntProp(faucet, Prop_Send, "m_nSkin", 1);
	DispatchSpawn(faucet);
	g_iSupplyFaucetParent[faucet] = EntIndexToEntRef(parent);
	int upright = CreateEntityByName("phys_keepupright");
	if (Titan_IsValidEnt(upright))
	{
		DispatchKeyValueVector(upright, "origin", pos);
		DispatchKeyValueVector(upright, "angles", ang);
		DispatchKeyValue(upright, "attach1", name);
		DispatchKeyValue(upright, "angularlimit", "45");
		DispatchSpawn(upright);
		Titan_SetParent(parent, upright);
		ActivateEntity(upright);
	}
	SetEntPropEnt(parent, Prop_Send, "m_hEffectEntity", faucet);
	Titan_SetParent(parent, faucet);
	Util_CreateOutline(faucet, g_sFaucetModel[tier], g_sFaucetScale[tier], pos, ang, Hook_OutlineTransmit, 1);

	float dir[3];
	TE_SetupSparks(pos, dir, 8, 3);
	TE_SendToAll();
	EmitSoundToAll("player/fall_damage_dealt.wav", faucet);
	Floor_SpawnBadges(pos, GetRandomInt(5, 10), SOURCE_FAUCET);
	EmitSoundToAll("player/taunt_table_flip_bubbly_pot_water.wav", faucet);
	Util_UnstickPlayers("supply");

	g_iFaucetTier[faucet] = tier;
	g_bFaucetSpecial[faucet] = special;
	g_flFaucetLootSeconds[faucet] = lootSeconds > 0.0 ? lootSeconds : 7.5;
	g_iFaucetTimeleft[faucet] = DESPAWNTIME_SUPPLYFAUCET;
	strcopy(g_sFaucetRoll[faucet], FAUCET_ROLL_LEN, rollId);
	strcopy(g_sFaucetName[faucet], sizeof(g_sFaucetName[]), tierName);
	CreateTimer(1.0, Timer_FaucetCountdown, EntIndexToEntRef(faucet), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

float Faucet_LootSeconds(int faucet)
{
	return g_flFaucetLootSeconds[faucet];
}

void Faucet_Name(int faucet, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sFaucetName[faucet]);
}

/** Legacy loot panel line with the faucet's remaining time. */
void Faucet_PanelText(int faucet, char[] out, int maxlen)
{
	int left = g_iFaucetTimeleft[faucet];
	if (left > 60)
	{
		Format(out, maxlen, "%sHold [RELOAD] to Break %s SUPPLY FAUCET\n%02d:%02d\n \n", out, g_sFaucetName[faucet], left / 60, left % 60);
	}
	else
	{
		Format(out, maxlen, "%sHold [RELOAD] to Break %s SUPPLY FAUCET\n%ds\n \n", out, g_sFaucetName[faucet], left);
	}
}

public Action Timer_FaucetCountdown(Handle timer, int ref)
{
	int faucet = EntRefToEntIndex(ref);
	if (faucet <= 0 || g_iSupplyFaucetParent[faucet] == INVALID_ENT_REFERENCE)
	{
		return Plugin_Stop;
	}
	if (g_iFaucetTimeleft[faucet] > 0)
	{
		g_iFaucetTimeleft[faucet]--;
		return Plugin_Continue;
	}
	Faucet_Destroy(faucet);
	PrintCenterTextAll("A supply faucet has vanished!");
	return Plugin_Stop;
}

void Faucet_Collect(int client, int faucet)
{
	char rollId[FAUCET_ROLL_LEN];
	strcopy(rollId, sizeof(rollId), g_sFaucetRoll[faucet]);
	bool special = g_bFaucetSpecial[faucet];
	int team = GetClientTeam(client);
	Loot_Emit(client, "faucet", SOURCE_FAUCET, rollId, "looter");
	if (special && g_bLaw)
	{
		Law_Progress(client, 0, LAW_SUPPLY_FAUCET);
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Titan_IsValidClient(i, false) && GetClientTeam(i) == team)
		{
			Loot_Emit(i, "faucet", SOURCE_FAUCET, rollId, "team");
		}
	}
	float pos[3];
	GetEntPropVector(faucet, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] -= g_flFaucetOffset[g_iFaucetTier[faucet]];
	Titan_CreateParticleAt("utaunt_electricity_cloud_parent_WB", pos, 6.0);
	EmitSoundToAll("weapons/gas_can_explode.wav", faucet);
	Util_StopSound(client, "misc/hologram_start.wav");
	Faucet_Destroy(faucet);
}

void Faucet_Destroy(int faucet)
{
	int parent = EntRefToEntIndex(g_iSupplyFaucetParent[faucet]);
	g_iSupplyFaucetParent[faucet] = INVALID_ENT_REFERENCE;
	g_iFaucetTimeleft[faucet] = 0;
	g_bFaucetSpecial[faucet] = false;
	g_sFaucetRoll[faucet][0] = '\0';
	g_sFaucetName[faucet][0] = '\0';
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i, false))
		{
			StopSound(i, SNDCHAN_AUTO, "player/taunt_table_flip_bubbly_pot_water.wav");
		}
	}
	if (parent > 0)
	{
		AcceptEntityInput(parent, "KillHierarchy");
	}
	else if (Titan_IsValidEnt(faucet))
	{
		AcceptEntityInput(faucet, "KillHierarchy");
	}
}
