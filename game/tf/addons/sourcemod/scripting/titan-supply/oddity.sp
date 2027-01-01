// Oddity collectibles (legacy titan/law/oddity.sp). End-game oddities of the
// map come from GET /supply/oddities?map= (legacy `law_spawn`, cached 1 h in
// SQLite by titan-api) and spawn every round; random oddities come on a timer
// (oddity_timer.sp, #3711) or from staff. Collecting one awards base XP (xp:oddity 25 / xp:endgameItem 250,
// boosted server-side) and the law codes collect_*.

#define ODDITY_ENDGAME_PARTICLE "burningplayer_flyingbits"

void Oddity_Precache()
{
	for (int i = 0; i < sizeof(g_sOddityModels); i++)
	{
		PrecacheModel(g_sOddityModels[i]);
	}
}

/** Spawn the map's end-game oddities (legacy Law_SpawnItems on round start). */
void Oddity_LoadMapSpawns()
{
	if (!g_bApi)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	GetMapDisplayName(map, map, sizeof(map));
	StringMap query = new StringMap();
	query.SetString("map", map);
	TitanAPI_Get("/supply/oddities", query, OnOdditySpawns, 0, 3600);
	delete query;
}

public void OnOdditySpawns(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		return;
	}
	JSONArray items = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	if (items == null)
	{
		return;
	}
	char model[PLATFORM_MAX_PATH];
	float pos[3];
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("model", model, sizeof(model));
		pos[0] = Oddity_Number(item, "x");
		pos[1] = Oddity_Number(item, "y");
		pos[2] = Oddity_Number(item, "z");
		delete item;
		if (StrContains(model, "models/") == 0 && StrContains(model, "..") == -1)
		{
			Oddity_Spawn(model, ODDITY_ENDGAME_PARTICLE, pos, 1.5, false, true);
		}
	}
	delete items;
}

/** JSON number as float: ripext reads integral numbers only with GetInt and reals only with GetFloat. */
static float Oddity_Number(JSONObject o, const char[] key)
{
	int i = o.GetInt(key);
	return i != 0 ? float(i) : o.GetFloat(key);
}

/** Legacy Server_SpawnOddities (admin command): one to five random oddities at saved positions. */
void Oddity_SpawnRandom()
{
	int count = GetRandomInt(1, 5);
	for (int i = 0; i < count; i++)
	{
		if (!Util_IsSpot(g_flPosOddity[i]))
		{
			continue;
		}
		Oddity_Spawn(g_sOddityModels[GetRandomInt(0, sizeof(g_sOddityModels) - 1)], "", g_flPosOddity[i], 2.0, true, false);
	}
}

void Oddity_Spawn(const char[] model, const char[] particle, const float origin[3], float size, bool oneUse, bool endGame, float lifetime = 60.0)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	float pos[3], vel[3];
	Util_ScatterPoint(origin, pos);
	vel[0] = GetRandomFloat(-200.0, 200.0);
	vel[1] = GetRandomFloat(-200.0, 200.0);
	vel[2] = GetRandomFloat(300.0, 500.0);
	int entity = CreateEntityByName("prop_physics_override");
	if (!Titan_IsValidEnt(entity))
	{
		return;
	}
	char name[64];
	Format(name, sizeof(name), "Oddity_%s%s%d", oneUse ? "OneUse_" : "", endGame ? "EndGame_" : "", entity);
	DispatchKeyValue(entity, "targetname", name);
	PrecacheModel(model, true);
	DispatchKeyValueVector(entity, "origin", pos);
	DispatchKeyValueVector(entity, "basevelocity", vel);
	DispatchKeyValueVector(entity, "velocity", vel);
	DispatchKeyValue(entity, "spawnflags", "4");
	DispatchKeyValue(entity, "massScale", "100.0");
	DispatchKeyValue(entity, "model", model);
	DispatchSpawn(entity);
	Util_WatchFall(entity);
	SetEntityGravity(entity, 0.5);
	SetEntPropFloat(entity, Prop_Data, "m_flFriction", 0.8);
	SetEntPropFloat(entity, Prop_Send, "m_flElasticity", 0.45);
	SetEntProp(entity, Prop_Data, "m_CollisionGroup", 1);
	SetEntProp(entity, Prop_Data, "m_usSolidFlags", 0x18);
	SetEntProp(entity, Prop_Data, "m_nSolidType", 6);
	SetEntPropFloat(entity, Prop_Send, "m_flModelScale", size);
	if (endGame)
	{
		if (particle[0] != '\0')
		{
			Titan_AttachParticle(entity, particle);
		}
	}
	else
	{
		Titan_KillEntityIn(entity, lifetime);
	}
	Outline_Create(entity, pos, Hook_AimedOutline);
	SDKHook(entity, SDKHook_SetTransmit, Hook_OddityTransmit);
}

/** An oddity disappears for players who already collected it. */
public Action Hook_OddityTransmit(int entity, int client)
{
	if (!Titan_IsValidClient(client, false))
	{
		return Plugin_Handled;
	}
	return g_hOddityPicked[client].FindValue(EntIndexToEntRef(entity)) == -1 ? Plugin_Continue : Plugin_Handled;
}

/** Law code of a collected oddity model (legacy model substring table). */
void Oddity_LawCode(const char[] model, char[] code, int maxlen)
{
	static const char needles[][] =
	{
		"mighty_pirate", "c_invasion_bat", "c_tw_eagle", "bird", "yeti_hardhat", "tape_wrap",
		"foot_spray_can01", "pill_bottle01", "barbell", "bottle001", "orange_cone001", "grain_sack",
		"fire_extinguisher", "lantern001", "lunchbag", "metalbucket001", "tire001", "oilcan0",
		"paint_can00", "bookpile_01", "table", "chair", "blacksmith_hammer", "ingot001", "skull",
		"bell001", "trophy_bass", "mop_and_bucket", "soldier_officer", "med_blackboard", "clipboard"
	};
	static const char codes[][] =
	{
		"collect_pirate", "collect_saber", "collect_staff", "collect_bird", "collect_hardhat", "collect_tapewrap",
		"collect_spraycan", "collect_pillbottle", "collect_barbell", "collect_bottle", "collect_cone", "collect_grainsack",
		"collect_extinguisher", "collect_lantern", "collect_lunchbag", "collect_metalbucket", "collect_tire", "collect_gascan",
		"collect_paintcan", "collect_bookpile", "collect_table", "collect_chair", "collect_blacksmithhammer", "collect_goldingot", "collect_skull",
		"collect_bell", "collect_trophybass", "collect_mopnbucket", "collect_teamcaptain", "collect_blackboard", "collect_clipboard"
	};
	code[0] = '\0';
	for (int i = 0; i < sizeof(needles); i++)
	{
		if (StrContains(model, needles[i]) != -1)
		{
			strcopy(code, maxlen, codes[i]);
			return;
		}
	}
	int crystal = StrContains(model, "moon_cube_crystal");
	if (crystal != -1)
	{
		int at = StrContains(model, "crystal0");
		if (at != -1)
		{
			Format(code, maxlen, "collect_cube_crystal0%c", model[at + 8]);
		}
	}
}

void Oddity_Collect(int client, int pickup)
{
	if (Floor_Doomed(pickup))
	{
		return; // somebody else took it in this frame
	}
	char name[64], model[PLATFORM_MAX_PATH];
	GetEntPropString(pickup, Prop_Data, "m_iName", name, sizeof(name));
	GetEntPropString(pickup, Prop_Data, "m_ModelName", model, sizeof(model));
	int ref = EntIndexToEntRef(pickup);
	if (StrContains(name, "_OneUse") != -1)
	{
		RemoveEntity(pickup);
	}
	else if (g_hOddityPicked[client].FindValue(ref) == -1)
	{
		g_hOddityPicked[client].Push(ref);
		int taken[2];
		taken[0] = GetSteamAccountID(client, false);
		taken[1] = ref;
		g_hOddityTaken.PushArray(taken);
	}
	if (StrContains(name, "_EndGame") == -1)
	{
		if (g_bLaw)
		{
			Law_Progress(client, 0, LAW_COLLECT_ITEM);
			if (!Halloween_Collected(client, model))
			{
				char code[48];
				Oddity_LawCode(model, code, sizeof(code));
				if (code[0] != '\0')
				{
					Law_Progress(client, 0, code);
				}
			}
		}
		char playerName[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, playerName, sizeof(playerName));
		// Everyone can collect one that stays up, so only its finder reads it.
		Titan_PrintNamed(StrContains(name, "_OneUse") != -1 ? 0 : client, "%s has earned from collecting an oddity: \x07%s25 XP", playerName, SUPPLY_RARITY_MYTHIC);
		Loot_AwardXP(client, 25000, "oddity");
		return;
	}
	if (g_bLaw)
	{
		if (StrContains(model, "sword") != -1)
		{
			Law_Progress(client, 0, LAW_COLLECT_ENDGAME_ITEM_SWORD);
		}
		else if (StrContains(model, "saber") != -1)
		{
			Law_Progress(client, 0, LAW_COLLECT_ENDGAME_ITEM_SABER);
		}
		Law_Progress(client, 0, LAW_COLLECT_ENDGAME_ITEM);
	}
	Loot_AwardXP(client, 250000, "endgameItem");
}

/** A new round brings new oddities. Not at the round's end: the old ones stand until then (#3952). */
void Oddity_ForgetPicked()
{
	g_hOddityTaken.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_hOddityPicked[client].Clear();
	}
}

/** Who comes back in the same round has what they collected before. */
void Oddity_RestorePicked(int client)
{
	g_hOddityPicked[client].Clear();
	int account = IsFakeClient(client) ? 0 : GetSteamAccountID(client, false);
	if (account == 0)
	{
		return;
	}
	for (int i = 0; i < g_hOddityTaken.Length; i++)
	{
		if (g_hOddityTaken.Get(i, 0) == account)
		{
			g_hOddityPicked[client].Push(g_hOddityTaken.Get(i, 1));
		}
	}
}
