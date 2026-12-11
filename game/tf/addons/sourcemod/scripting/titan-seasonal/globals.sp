// titan-seasonal: shared state, cached settings, game-mode checks, optional
// law / economy wrappers and small entity helpers.

#define SEASONAL_TAG "\x07B5B5B5titan.tf | \x01"
#define TIP_TAG      "\x07FFD700Tip | \x01"

bool g_bApi;
bool g_bLaw;
bool g_bEconomy;
bool g_bIdle;
bool g_bAttrib;

Handle g_hEventHud;
Handle g_hSDKUpdateObjectiveResource;
Handle g_hSDKEquipWearable;

bool g_bSnowSetting[MAXPLAYERS + 1];
bool g_bInSpawn[MAXPLAYERS + 1];

void Seasonal_ResetClient(int client)
{
	g_bSnowSetting[client] = true;
	g_bInSpawn[client] = false;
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
	int value = 1;
	g_bSnowSetting[client] = !TitanAPI_GetSetting(client, "snow", value) || value != 0;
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
	return Seasonal_ServerTypeContains("Idle") || Seasonal_ServerTypeContains("Sandbox");
}

bool Seasonal_IsDodgeball()
{
	return Seasonal_ServerTypeContains("Dodgeball");
}

/** Modes where the holiday spawns stay off (legacy: battle royale, WarioWare, TF2Ware, SF2). */
bool Seasonal_NoSpawnMode()
{
	return Seasonal_MapContains("br_") || Seasonal_MapContains("warioware_") || Seasonal_MapContains("tf2ware2_")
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

bool Seasonal_IsIdle(int client)
{
	return g_bIdle && IdleSys_IsClientIdle(client);
}

/** Legacy GetRandomAliveNonAFKPlayer: on the ground, not AFK, outside spawn (unless allowed), humans in MvM. */
int Seasonal_RandomAlivePlayer(bool allowInSpawn = false)
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	bool mvm = Seasonal_IsMvM();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || !IsPlayerAlive(i) || !(GetEntityFlags(i) & FL_ONGROUND))
		{
			continue;
		}
		bool bot = IsFakeClient(i);
		if ((!bot && Seasonal_IsIdle(i)) || (mvm && bot) || (!allowInSpawn && g_bInSpawn[i]))
		{
			continue;
		}
		candidates[count++] = i;
	}
	return count == 0 ? -1 : candidates[GetRandomInt(0, count - 1)];
}

void Seasonal_SavePosition(float pos[3], bool allowInSpawn)
{
	int client = Seasonal_RandomAlivePlayer(allowInSpawn);
	if (client > 0)
	{
		GetClientAbsOrigin(client, pos);
	}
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

/** Respawn-room tracking (legacy Hook_EnterSpawn / Hook_LeaveSpawn): random spawn spots avoid spawn rooms. */
public void Hook_EnterSpawn(int room, int client)
{
	if (client > 0 && client <= MaxClients && IsClientInGame(client) && IsPlayerAlive(client))
	{
		g_bInSpawn[client] = true;
	}
}

public void Hook_LeaveSpawn(int room, int client)
{
	if (client > 0 && client <= MaxClients)
	{
		g_bInSpawn[client] = false;
	}
}

/** Track respawn rooms (legacy titan/event.sp OnEntityCreated func_respawnroom). */
void Seasonal_OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "func_respawnroom", false))
	{
		SDKHook(entity, SDKHook_StartTouch, Hook_EnterSpawn);
		SDKHook(entity, SDKHook_EndTouch, Hook_LeaveSpawn);
	}
}
