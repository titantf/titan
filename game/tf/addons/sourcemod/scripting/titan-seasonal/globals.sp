// titan-seasonal: shared state, cached settings, game-mode checks, optional
// law / economy wrappers and small entity helpers.

#define SEASONAL_TAG TITAN_TAG
#define TIP_TAG      "\x07C8CBC2Tip | \x07FFFFFF"

bool g_bApi;
bool g_bLaw;
bool g_bEconomy;
bool g_bAttrib;

Handle g_hEventHud;
Handle g_hSDKUpdateObjectiveResource;
Handle g_hSDKEquipWearable;

bool g_bSnowSetting[MAXPLAYERS + 1];
bool g_bLowPerformance[MAXPLAYERS + 1]; // no snow and fog for this player (titan/lowperf.inc)
bool g_bNoFireworks[MAXPLAYERS + 1];    // nor fireworks and confetti: only by their own Low Performance Mode, not for outdated content

void Seasonal_ResetClient(int client)
{
	g_bSnowSetting[client] = true;
	g_bLowPerformance[client] = false;
	g_bNoFireworks[client] = false;
	RickMay_ResetClient(client);
}

bool Seasonal_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

void Seasonal_LoadSettings(int client)
{
	if (!g_bApi || !Seasonal_IsHuman(client))
	{
		return;
	}
	g_bLowPerformance[client] = Titan_IsLowPerformance(client);
	g_bNoFireworks[client] = Titan_ChoseLowPerformance(client);
	int value = 1;
	bool snow = !TitanAPI_GetSetting(client, "snow", value) || value != 0;
	if (snow != g_bSnowSetting[client])
	{
		// Changed in the settings menu or on the website: show or hide it now (weather.sp).
		g_bSnowSetting[client] = snow;
		Weather_ApplySetting(client);
	}
}

/** True once per visit of a player: `told` keeps the user ID each slot was told with, so a map change does not repeat a line. */
bool Seasonal_TellOnce(int client, int told[MAXPLAYERS + 1])
{
	if (!Seasonal_IsHuman(client) || told[client] == GetClientUserId(client))
	{
		return false;
	}
	told[client] = GetClientUserId(client);
	return true;
}

void Seasonal_Reply(int client, const char[] format, any ...)
{
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	if (client == 0)
	{
		PrintToServer("titan.tf | %s", buffer);
		return;
	}
	PrintToChat(client, "%s%s", SEASONAL_TAG, buffer);
}

bool Seasonal_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle, false) != -1;
}

bool Seasonal_ServerTypeContains(const char[] needle)
{
	static ConVar cv = null;
	if (cv == null)
	{
		cv = FindConVar("sm_servertype");
	}
	if (cv == null)
	{
		return false;
	}
	char type[64];
	cv.GetString(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

bool Seasonal_IsMvM()
{
	return Seasonal_MapContains("mvm_") || Seasonal_IsAOT();
}

bool Seasonal_IsAOT()
{
	return Seasonal_ServerTypeContains("Attack on Teufort");
}

bool Seasonal_IsMachineAttacks()
{
	return Seasonal_MapContains("mvm_ma_");
}

bool Seasonal_IsSF2()
{
	return Seasonal_ServerTypeContains("Slender Fortress");
}

bool Seasonal_IsFarmMode()
{
	return TitanNoPay_Is();
}

bool Seasonal_IsDodgeball()
{
	return Seasonal_ServerTypeContains("Dodgeball");
}

/** Modes where the holiday spawns stay off (legacy: battle royale, WarioWare, TF2Ware, SF2). */
bool Seasonal_NoSpawnMode()
{
	return Seasonal_MapContains("br_") || Seasonal_MapContains("warioware_") || Seasonal_MapContains("tf2ware")
		|| Seasonal_IsSF2();
}

/** Legacy "normal mode" (no VSH / FF2 / deathrun / SF2 / prop hunt server type). */
bool Seasonal_IsNormalMode()
{
	return !(Seasonal_ServerTypeContains("VS Saxton Hale") || Seasonal_ServerTypeContains("Freak Fortress")
		|| Seasonal_ServerTypeContains("Deathrun") || Seasonal_ServerTypeContains("Slender Fortress")
		|| Seasonal_ServerTypeContains("Prop Hunt"));
}

int Seasonal_HumanCount()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Seasonal_IsHuman(i))
		{
			count++;
		}
	}
	return count;
}

/**
 * Fresh spots for the holiday spawns (bosses, the zombie horde, Rick May
 * statues, rare spells) from the shared spot finder (include/titan/spots.inc,
 * #948): a nav mesh spot first, then near a player, then near a pack, each
 * checked for ground, room, spawn rooms, hurt triggers, objectives, players,
 * spacing and fairness. Fills slots 0..found-1 and returns found; the other
 * slots keep their last point. A bigger hull (bosses, #1309) needs that much
 * room on the spot; 0 keeps a player's.
 */
int Seasonal_SaveSpots(float slots[][3], int count, float hullRadius = 0.0, float hullHeight = 0.0)
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = count;
	if (hullRadius > 0.0)
	{
		opt.hullRadius = hullRadius;
	}
	if (hullHeight > 0.0)
	{
		opt.hullHeight = hullHeight;
	}
	float spots[TITAN_SPOTS_MAX][3];
	TitanSpotSource sources[TITAN_SPOTS_MAX];
	int found = TitanSpots_Find(spots, sources, opt);
	for (int i = 0; i < found && i < count; i++)
	{
		slots[i] = spots[i];
	}
	return found < count ? found : count;
}

/** Seasonal_SaveSpots for one slot. */
void Seasonal_SaveSpot(float pos[3])
{
	float one[1][3];
	one[0] = pos;
	Seasonal_SaveSpots(one, 1);
	pos = one[0];
}

/** HUD line to every human (legacy g_hLootingHud announcements). */
void Seasonal_HudAll(int r, int g, int b, const char[] text, bool skipMachineAttacks = true)
{
	if (skipMachineAttacks && Seasonal_IsMachineAttacks())
	{
		return;
	}
	SetHudTextParams(-1.0, 0.73, 5.0, r, g, b, 255);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Seasonal_IsHuman(i))
		{
			ShowSyncHudText(i, g_hEventHud, "%s", text);
		}
	}
}

/** Optional titan-law progress (`Law_Progress`). */
void Seasonal_Law(int client, const char[] code, int points = 1)
{
	if (g_bLaw && Seasonal_IsHuman(client))
	{
		Law_Progress(client, 0, code, points);
	}
}

/** Optional titan-economy base XP (milli-XP) for a registered reason. */
void Seasonal_AwardXP(int client, int baseMilliXp, const char[] reason)
{
	if (g_bEconomy && Seasonal_IsHuman(client))
	{
		TitanEconomy_AwardXP(client, baseMilliXp, reason);
	}
}

/** Legacy CreateHat (titan/stock/hat.sp): a wearable by item index (quality, level, unusual effect). */
bool Seasonal_CreateHat(int client, int itemIndex, int level, int quality, int effect = 0)
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	int hat = CreateEntityByName("tf_wearable");
	if (hat <= MaxClients || !IsValidEntity(hat))
	{
		return false;
	}
	char netClass[64];
	GetEntityNetClass(hat, netClass, sizeof(netClass));
	SetEntData(hat, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), itemIndex);
	SetEntData(hat, FindSendPropInfo(netClass, "m_bInitialized"), 1);
	SetEntData(hat, FindSendPropInfo(netClass, "m_iEntityLevel"), level);
	SetEntData(hat, FindSendPropInfo(netClass, "m_iEntityQuality"), quality);
	SetEntProp(hat, Prop_Send, "m_bValidatedAttachedEntity", 1);
	if (effect > 0 && g_bAttrib)
	{
		TF2Attrib_SetByDefIndex(hat, 134, float(effect));
	}
	DispatchSpawn(hat);
	if (g_hSDKEquipWearable == null)
	{
		RemoveEntity(hat);
		return false;
	}
	SDKCall(g_hSDKEquipWearable, client, hat);
	return true;
}


/** Gamedata of the legacy core (tf2.titan): EquipWearable, UpdateObjectiveResource. */
void Globals_LoadGameData()
{
	GameData conf = new GameData("tf2.titan");
	if (conf == null)
	{
		LogError("titan-seasonal: gamedata tf2.titan not found; holiday hats are disabled");
		return;
	}
	StartPrepSDKCall(SDKCall_Player);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Virtual, "CTFPlayer::EquipWearable"))
	{
		PrepSDKCall_AddParameter(SDKType_CBaseEntity, SDKPass_Pointer);
		g_hSDKEquipWearable = EndPrepSDKCall();
	}
	StartPrepSDKCall(SDKCall_Entity);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CPopulationManager::UpdateObjectiveResource"))
	{
		g_hSDKUpdateObjectiveResource = EndPrepSDKCall();
	}
	delete conf;
}

/** Remove every wearable of a player (legacy StripHats). */
void Seasonal_StripHats(int client)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client)
		{
			RemoveEntity(entity);
		}
	}
}
