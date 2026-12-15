// titan-legends: a robot of the wave becomes the legend. Once per wave window
// (LEGENDS_WAVE_DELAY after it opened), the next BLU bot that spawns is
// promoted: the legend's class, its weapons and cosmetics by defindex
// (tf_econ_data names the entity; items without a defindex were skipped by
// the poll), the giant robot model, the legend's robot health, its name in
// chat, over its head and on the scoreboard, and a tank-wave sound.

// tf_econ_data (vendored, enabled; no include in the repo): declared here,
// optional (AskPluginLoad2). Without it the legend keeps the bot's weapons.
native bool TF2Econ_GetItemClassName(int defindex, char[] buffer, int maxlen);
native int TF2Econ_GetItemLoadoutSlot(int defindex, TFClassType playerClass);
native bool TF2Econ_TranslateWeaponEntForClass(char[] buffer, int maxlen, TFClassType playerClass);

void Spawn_MarkOptional()
{
	MarkNativeAsOptional("TF2Econ_GetItemClassName");
	MarkNativeAsOptional("TF2Econ_GetItemLoadoutSlot");
	MarkNativeAsOptional("TF2Econ_TranslateWeaponEntForClass");
}

public void Spawn_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bRobotServer || !g_bWindowOpen || g_bSpawnedThisWindow || g_iBoss != 0)
	{
		return;
	}
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsFakeClient(client) || GetClientTeam(client) != view_as<int>(TFTeam_Blue))
	{
		return;
	}
	// The MvM spawner sets the robot up right after the spawn: promote after it.
	CreateTimer(0.2, Timer_Promote, userid, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Promote(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Spawn_CanPromote(client))
	{
		return Plugin_Stop;
	}
	Legend legend;
	if (Poll_Pick(legend))
	{
		Spawn_Promote(client, legend);
	}
	return Plugin_Stop;
}

static bool Spawn_CanPromote(int client)
{
	if (!g_bRobotServer || !g_bWindowOpen || g_bSpawnedThisWindow || g_iBoss != 0 || !g_bAttrib)
	{
		return false;
	}
	if (GetEngineTime() - g_fWindowOpenedAt < LEGENDS_WAVE_DELAY || Legends_CountHumans() == 0)
	{
		return false;
	}
	if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetClientTeam(client) != view_as<int>(TFTeam_Blue))
	{
		return false;
	}
	// Sentry busters keep their job.
	char text[PLATFORM_MAX_PATH];
	GetClientModel(client, text, sizeof(text));
	if (StrContains(text, "buster", false) != -1)
	{
		return false;
	}
	GetClientName(client, text, sizeof(text));
	return StrContains(text, "buster", false) == -1;
}

void Spawn_Promote(int client, const Legend legend)
{
	g_iBoss = client;
	g_iBossUserId = GetClientUserId(client);
	g_Boss = legend;
	g_iBossRobotHealth = Legends_RobotHealth(legend.robotHealth, legend.health);
	g_iBossLastHealth = g_iBossRobotHealth;
	g_iBossFatalRemaining = -1;
	g_bSpawnedThisWindow = true;
	g_iLastSlot = legend.slot;

	TFClassType cls = view_as<TFClassType>(legend.classType);
	if (TF2_GetPlayerClass(client) != cls)
	{
		TF2_SetPlayerClass(client, cls, false, true);
		TF2_RegeneratePlayer(client);
	}

	// The spawner's attributes go; the legend is a slow, heavy giant with its robot health.
	TF2Attrib_RemoveAll(client);
	TF2Attrib_SetByDefIndex(client, 26, float(g_iBossRobotHealth - Legends_ClassBaseHealth(legend.classType)));
	TF2Attrib_SetByDefIndex(client, 107, 0.6);
	TF2Attrib_SetByDefIndex(client, 252, 0.4);
	TF2Attrib_SetByDefIndex(client, 329, 0.4);

	Spawn_StripWearables(client);
	for (int i = 0; i < legend.weaponCount; i++)
	{
		Spawn_GiveWeapon(client, legend.classType, legend.weapons[i]);
	}
	for (int i = 0; i < legend.cosmeticCount; i++)
	{
		Spawn_GiveCosmetic(client, legend.classType, legend.cosmetics[i]);
	}
	Spawn_RefillAmmo(client);
	Titan_SwitchToSlot(client, GetPlayerWeaponSlot(client, 0) != -1 ? 0 : 2);

	char model[PLATFORM_MAX_PATH];
	if (Legends_RobotModel(legend.classType, model, sizeof(model)))
	{
		SetVariantString(model);
		AcceptEntityInput(client, "SetCustomModel");
		SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 1);
	}
	SetEntPropFloat(client, Prop_Send, "m_flModelScale", LEGENDS_MODEL_SCALE);
	SetEntProp(client, Prop_Send, "m_bIsMiniBoss", 1);
	SetEntityHealth(client, g_iBossRobotHealth);

	char title[128];
	Legends_Title(legend, title, sizeof(title));
	GetClientName(client, g_sBossOriginalName, sizeof(g_sBossOriginalName));
	SetClientName(client, title);
	Spawn_NameTag(client, title);

	SDKHook(client, SDKHook_OnTakeDamageAlive, Fight_OnTakeDamage);
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, Fight_OnTakeDamagePost);

	char color[8], health[16];
	Legends_TeamColor(legend, color, sizeof(color));
	Titan_FormatNumber(g_iBossRobotHealth, health, sizeof(health));
	PrintToChatAll("\x07%s%s\x01 has joined the wave with \x07%s%s\x01 health!", color, title, color, health);
	EmitSoundToAll(LEGENDS_TANK_SOUND);
	Powers_Start(client);
}

/** Item entity setup (titan-seasonal Seasonal_CreateHat): defindex, unique quality, level 1. */
static void Spawn_InitItem(int item, int defindex)
{
	char netClass[64];
	GetEntityNetClass(item, netClass, sizeof(netClass));
	SetEntData(item, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), defindex);
	SetEntData(item, FindSendPropInfo(netClass, "m_bInitialized"), 1);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityLevel"), 1);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityQuality"), 6);
	SetEntProp(item, Prop_Send, "m_bValidatedAttachedEntity", 1);
}

/** Replace the weapon of the item's slot with the item (a wearable weapon like a shield too). */
static void Spawn_GiveWeapon(int client, int classType, int defindex)
{
	char classname[64];
	if (!g_bEcon || !TF2Econ_GetItemClassName(defindex, classname, sizeof(classname)))
	{
		return;
	}
	TFClassType cls = view_as<TFClassType>(classType);
	int slot = Legends_WeaponSlot(classType, TF2Econ_GetItemLoadoutSlot(defindex, cls));
	if (slot == -1 || !TF2Econ_TranslateWeaponEntForClass(classname, sizeof(classname), cls))
	{
		return;
	}
	// Builders and sappers need object types set up: the stock one stays.
	if (StrEqual(classname, "tf_weapon_builder") || StrEqual(classname, "tf_weapon_sapper"))
	{
		return;
	}
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	bool wearable = StrContains(classname, "tf_wearable") == 0;
	if (wearable && g_hSDKEquipWearable == null)
	{
		return;
	}
	int item = CreateEntityByName(classname);
	if (item <= MaxClients || !IsValidEntity(item))
	{
		return;
	}
	Spawn_InitItem(item, defindex);
	DispatchSpawn(item);
	TF2_RemoveWeaponSlot(client, slot);
	if (wearable)
	{
		SDKCall(g_hSDKEquipWearable, client, item);
	}
	else
	{
		EquipPlayerWeapon(client, item);
	}
}

/** A cosmetic the legend's class can wear (head / misc slots). */
static void Spawn_GiveCosmetic(int client, int classType, int defindex)
{
	if (g_hSDKEquipWearable == null || !Titan_CanSpawnEntity())
	{
		return;
	}
	if (g_bEcon)
	{
		int loadout = TF2Econ_GetItemLoadoutSlot(defindex, view_as<TFClassType>(classType));
		if (loadout != 7 && loadout != 8 && loadout != 10)
		{
			return;
		}
	}
	int hat = CreateEntityByName("tf_wearable");
	if (hat <= MaxClients || !IsValidEntity(hat))
	{
		return;
	}
	Spawn_InitItem(hat, defindex);
	DispatchSpawn(hat);
	SDKCall(g_hSDKEquipWearable, client, hat);
}

/** The bot's own wearables (hats of the popfile, wearable weapons of its old class). */
static void Spawn_StripWearables(int client)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client)
		{
			RemoveEntity(entity);
		}
	}
}

/** Full reserve ammo for every weapon of the legend (also each power tick). */
void Spawn_RefillAmmo(int client)
{
	for (int slot = 0; slot < 3; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon <= MaxClients || !HasEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType"))
		{
			continue;
		}
		int type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
		if (type > 0)
		{
			GivePlayerAmmo(client, 200, type, true);
		}
	}
}

/** "Legend IV · Name" floating over the robot's head, in its team colour. */
static void Spawn_NameTag(int client, const char[] title)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int text = CreateEntityByName("point_worldtext");
	if (text <= MaxClients)
	{
		return;
	}
	DispatchKeyValue(text, "message", title);
	DispatchKeyValue(text, "textsize", "14");
	DispatchKeyValue(text, "orientation", "1");
	if (g_Boss.blu)
	{
		DispatchKeyValue(text, "color", "153 204 255 255");
	}
	else
	{
		DispatchKeyValue(text, "color", "255 64 64 255");
	}
	DispatchSpawn(text);
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 165.0;
	TeleportEntity(text, pos, NULL_VECTOR, NULL_VECTOR);
	Titan_SetParent(client, text);
	g_iBossNameTag = EntIndexToEntRef(text);
}

/**
 * Undo the legend on its bot (the name, the tag, the attributes, the hooks)
 * and forget it. The bot itself stays to the game (dead, or killed by the caller).
 */
void Spawn_Clear()
{
	int client = g_iBoss;
	Powers_Stop();
	g_iBoss = 0;
	g_iBossUserId = 0;
	int tag = EntRefToEntIndex(g_iBossNameTag);
	if (tag > MaxClients)
	{
		RemoveEntity(tag);
	}
	g_iBossNameTag = INVALID_ENT_REFERENCE;
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	SDKUnhook(client, SDKHook_OnTakeDamageAlive, Fight_OnTakeDamage);
	SDKUnhook(client, SDKHook_OnTakeDamageAlivePost, Fight_OnTakeDamagePost);
	if (g_bAttrib)
	{
		TF2Attrib_RemoveAll(client);
	}
	SetEntProp(client, Prop_Send, "m_bIsMiniBoss", 0);
	SetEntPropFloat(client, Prop_Send, "m_flModelScale", 1.0);
	if (g_sBossOriginalName[0] != '\0')
	{
		SetClientName(client, g_sBossOriginalName);
	}
	g_sBossOriginalName[0] = '\0';
}
