// titan-cosmetics: shared state (cached `cosmetics` section and Titan+
// status), game-mode checks, gamedata SDK calls and the `cosmetics.set`
// emitter with its optimistic local patch.

#include "mode_pure.sp"

#define COS_TAG TITAN_TAG
#define SKIN_VALUE_MAX 128

/** What ends a skin copy (skin_copy.sp). Here because files before it use them. */
#define SKIN_END_SKIN (1 << 0)      // the skin came off or changed
#define SKIN_END_HIDE (1 << 1)      // disguise, cloak or another way to be hidden (titan/hidden.inc)
#define SKIN_END_DEATH (1 << 2)     // death, a Dead Ringer's fake one too
#define SKIN_END_LOADOUT (1 << 3)   // spawn, class change, resupply
#define SKIN_END_TAUNT (1 << 4)     // the taunt ended: for what only a taunt shows
#define SKIN_END_SWITCH (1 << 5)    // the player turned this kind of cover off (skin_weapons.sp)
#define SKIN_END_DISGUISE (1 << 6)  // the disguise that shows it (disguise_skin.sp)
/** Every copy ends with these. The map end clears all of them (SkinCopy_OnMapEnd). */
#define SKIN_END_ALWAYS (SKIN_END_SKIN | SKIN_END_HIDE | SKIN_END_DEATH | SKIN_END_LOADOUT)
/** The same for a copy on a disguise, which is not of the Spy's own skin. */
#define SKIN_ENDS_DISGUISE (SKIN_END_DISGUISE | SKIN_END_HIDE | SKIN_END_DEATH)

bool g_bApi;
bool g_bAttrib;

/** TF2Items is optional (not in the pinned runtime): item-giving features check this. */
bool Cosmetics_HasTF2Items()
{
	return GetExtensionFileStatus("tf2items.ext") == 1;
}

Handle g_hSDKEquipWearable;
Handle g_hSDKPlayTauntSceneFromItem;

/** Contract class keys (law TF_CLASSES), indexed by TFClassType (0 = unknown). */
char g_sClassKeys[10][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" };
char g_sClassNames[10][] = { "", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };

enum struct CosmeticsState
{
	bool loaded;
	bool plus;
	int bodyR;
	int bodyG;
	int bodyB;
	char respawn[64];
}

CosmeticsState g_Cos[MAXPLAYERS + 1];
/** Skin per class (index TFClassType 1..9): model path, "Random" or "". */
char g_sSkins[MAXPLAYERS + 1][10][SKIN_VALUE_MAX];

void Cosmetics_ResetClient(int client)
{
	CosmeticsState empty;
	empty.bodyR = 255;
	empty.bodyG = 255;
	empty.bodyB = 255;
	g_Cos[client] = empty;
	for (int i = 0; i < 10; i++)
	{
		g_sSkins[client][i][0] = '\0';
	}
	Effects_Reset(client);
	Skin_Reset(client);
}

bool Cosmetics_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

void Cosmetics_Reply(int client, const char[] format, any ...)
{
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	if (client == 0)
	{
		PrintToServer("titan.tf | %s", buffer);
		return;
	}
	PrintToChat(client, "%s%s", COS_TAG, buffer);
}

/** Read the cached `cosmetics` section and Titan+ status (never on hot paths). */
void Cosmetics_Load(int client)
{
	if (!g_bApi || !Cosmetics_IsHuman(client))
	{
		return;
	}
	bool plus = false;
	TitanAPI_GetBool(client, "profile.plus.active", plus);
	g_Cos[client].plus = plus;
	int value = 255;
	if (TitanAPI_GetInt(client, "cosmetics.bodyColor.r", value))
	{
		g_Cos[client].bodyR = value;
	}
	if (TitanAPI_GetInt(client, "cosmetics.bodyColor.g", value))
	{
		g_Cos[client].bodyG = value;
	}
	if (TitanAPI_GetInt(client, "cosmetics.bodyColor.b", value))
	{
		g_Cos[client].bodyB = value;
	}
	TitanAPI_GetString(client, "cosmetics.respawnEffect", g_Cos[client].respawn, sizeof(CosmeticsState::respawn));
	char path[48];
	for (int i = 1; i <= 9; i++)
	{
		Format(path, sizeof(path), "cosmetics.skins.%s", g_sClassKeys[i]);
		if (!TitanAPI_GetString(client, path, g_sSkins[client][i], SKIN_VALUE_MAX))
		{
			g_sSkins[client][i][0] = '\0';
		}
	}
	if (!g_Cos[client].loaded)
	{
		Effects_LoadSettings(client);
		SkinWeapons_Load(client);
	}
	g_Cos[client].loaded = true;
}

/** Emit `cosmetics.set` and patch the local snapshot at `section.key`. */
bool Cosmetics_Emit(int client, JSONObject payload, const char[] patchPath, JSONObject patch)
{
	bool ok = g_bApi && TitanAPI_Emit(client, TITAN_EV_COSMETICS_SET, payload, TITAN_EV_COSMETICS_SET_FLAGS);
	if (ok && patch != null)
	{
		TitanAPI_PatchLocal(client, patchPath, patch);
	}
	return ok;
}

bool Cosmetics_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle, false) != -1;
}

/** `sm_servertype`, "" while no plugin has made it. */
static void Cosmetics_ServerType(char[] type, int maxlen)
{
	static ConVar cv = null;
	type[0] = '\0';
	if (cv == null)
	{
		cv = FindConVar("sm_servertype");
	}
	if (cv != null)
	{
		cv.GetString(type, maxlen);
	}
}

bool Cosmetics_ServerTypeContains(const char[] needle)
{
	char type[64];
	Cosmetics_ServerType(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

/** Legacy g_bIsPropHunt (arena_ / ph_ maps), and every other map of the mode (#3735). */
bool Cosmetics_IsPropHunt()
{
	char map[PLATFORM_MAX_PATH], type[64];
	GetCurrentMap(map, sizeof(map));
	Cosmetics_ServerType(type, sizeof(type));
	return CosMode_IsPropHunt(map, type);
}

/** Modes without skins (legacy: prop hunt, zombie fortress, WarioWare, TF2Ware). */
bool Cosmetics_NoSkinMode()
{
	return Cosmetics_IsPropHunt() || Cosmetics_MapContains("szf_") || Cosmetics_MapContains("warioware_")
		|| Cosmetics_MapContains("tf2ware");
}

/** Boss modes (VSH / FF2): BLU is the boss and keeps its model. */
bool Cosmetics_BossMode()
{
	return Cosmetics_ServerTypeContains("VS Saxton Hale") || Cosmetics_ServerTypeContains("Freak Fortress")
		|| Cosmetics_ServerTypeContains("Deathrun");
}

/** Idle / sandbox servers (legacy g_bIsFarmMode). */
bool Cosmetics_FarmMode()
{
	return TitanNoPay_Is();
}

bool Cosmetics_ZombieMode()
{
	return Cosmetics_ServerTypeContains("Zombie");
}

/** Natives the plugin loads without (AskPluginLoad2). */
void Globals_MarkOptional()
{
	// tf2items.inc has no __ext_tf2items_SetNTVOptional: mark what we call.
	MarkNativeAsOptional("TF2Items_CreateItem");
	MarkNativeAsOptional("TF2Items_SetClassname");
	MarkNativeAsOptional("TF2Items_SetItemIndex");
	MarkNativeAsOptional("TF2Items_SetQuality");
	MarkNativeAsOptional("TF2Items_SetLevel");
	MarkNativeAsOptional("TF2Items_SetNumAttributes");
	MarkNativeAsOptional("TF2Items_GiveNamedItem");
	// The weapons a player found in the fight (skin_bow.sp).
	MarkNativeAsOptional("TitanRobotWeapons_HeldSlots");
	MarkNativeAsOptional("TitanLegends_HeldSlots");
	Medal_MarkOptional();
	TitanSlender_MarkOptional(); // skin_slender.sp
}

/** Gamedata of the legacy core (tf2.titan): EquipWearable and PlayTauntSceneFromItem. */
void Globals_LoadGameData()
{
	GameData conf = new GameData("tf2.titan");
	if (conf == null)
	{
		LogError("titan-cosmetics: gamedata tf2.titan not found; skins and taunts are disabled");
		return;
	}
	StartPrepSDKCall(SDKCall_Player);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Virtual, "CTFPlayer::EquipWearable"))
	{
		PrepSDKCall_AddParameter(SDKType_CBaseEntity, SDKPass_Pointer);
		g_hSDKEquipWearable = EndPrepSDKCall();
	}
	StartPrepSDKCall(SDKCall_Player);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CTFPlayer::PlayTauntSceneFromItem"))
	{
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_SetReturnInfo(SDKType_Bool, SDKPass_Plain);
		g_hSDKPlayTauntSceneFromItem = EndPrepSDKCall();
	}
	delete conf;
	if (g_hSDKEquipWearable == null)
	{
		LogError("titan-cosmetics: CTFPlayer::EquipWearable missing from tf2.titan gamedata");
	}
	if (g_hSDKPlayTauntSceneFromItem == null)
	{
		LogError("titan-cosmetics: CTFPlayer::PlayTauntSceneFromItem missing from tf2.titan gamedata");
	}
}
