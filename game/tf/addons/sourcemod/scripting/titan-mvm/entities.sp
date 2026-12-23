// titan-mvm: entity hooks of the legacy titan/event.sp OnEntityCreated that
// belong to MvM: holiday cash models (currency packs), power-up runes that
// land in a spawn room are removed, the "Tank Inbound: N HP" HUD for players
// with `tankNotifications`, and the vaccinator fix for bot medics / pyros.

static const char g_sCashAprilFools[][] = { "models/props_junk/watermelon01.mdl" };
static const char g_sCashHalloween[][] = { "models/props_halloween/halloween_gift.mdl" };
static const char g_sCashChristmas[][] =
{
	"models/effects/bday_gib01.mdl",
	"models/effects/bday_gib02.mdl",
	"models/effects/bday_gib03.mdl",
	"models/effects/bday_gib04.mdl"
};

void Entities_OnCreated(int entity, const char[] classname)
{
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return;
	}
	if (StrContains(classname, "currencypack") != -1)
	{
		SDKHook(entity, SDKHook_SpawnPost, Hook_CurrencySpawn);
	}
	else if (StrContains(classname, "item_powerup_rune") != -1)
	{
		SDKHook(entity, SDKHook_SpawnPost, Hook_RuneSpawn);
	}
	else if (StrEqual(classname, "tank_boss"))
	{
		SDKHook(entity, SDKHook_SpawnPost, Hook_TankSpawn);
	}
	else if (StrEqual(classname, "tf_wearable", false) && Mvm_IsMvM())
	{
		SDKHook(entity, SDKHook_SpawnPost, Hook_WearableSpawn);
	}
}

public void Hook_CurrencySpawn(int entity)
{
	SDKUnhook(entity, SDKHook_SpawnPost, Hook_CurrencySpawn);
	if (!(g_bAprilFools || g_bHalloween || g_bChristmas) || GetEntProp(entity, Prop_Send, "m_bDistributed") != 0)
	{
		return;
	}
	float angles[3];
	angles[1] = GetRandomFloat(0.0, 360.0);
	DispatchKeyValueVector(entity, "angles", angles);
	char model[PLATFORM_MAX_PATH];
	if (g_bAprilFools)
	{
		strcopy(model, sizeof(model), g_sCashAprilFools[GetRandomInt(0, sizeof(g_sCashAprilFools) - 1)]);
	}
	if (g_bHalloween)
	{
		strcopy(model, sizeof(model), g_sCashHalloween[GetRandomInt(0, sizeof(g_sCashHalloween) - 1)]);
	}
	if (g_bChristmas)
	{
		strcopy(model, sizeof(model), g_sCashChristmas[GetRandomInt(0, sizeof(g_sCashChristmas) - 1)]);
	}
	PrecacheModel(model, true);
	SetEntityModel(entity, model);
	SetEntPropFloat(entity, Prop_Send, "m_flModelScale", 1.0);
}

/** A power-up rune inside a func_respawnroom is removed (legacy Hook_OnRuneSpawn). */
public void Hook_RuneSpawn(int rune)
{
	SDKUnhook(rune, SDKHook_SpawnPost, Hook_RuneSpawn);
	float origin[3], mins[3], maxs[3];
	GetEntPropVector(rune, Prop_Data, "m_vecAbsOrigin", origin);
	GetEntPropVector(rune, Prop_Data, "m_vecMins", mins);
	GetEntPropVector(rune, Prop_Data, "m_vecMaxs", maxs);
	int room = -1;
	while ((room = FindEntityByClassname(room, "func_respawnroom")) != -1)
	{
		Handle trace = TR_ClipRayHullToEntityEx(origin, origin, mins, maxs, MASK_ALL, room);
		bool hit = TR_DidHit(trace);
		delete trace;
		if (hit)
		{
			RemoveEntity(rune);
			return;
		}
	}
}

public void Hook_TankSpawn(int entity)
{
	SDKUnhook(entity, SDKHook_SpawnPost, Hook_TankSpawn);
	Novus_HookTank(entity);
	ScaleX1000_OnTank(entity);
	CreateTimer(1.1, Timer_TankSpawned, EntIndexToEntRef(entity), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_TankSpawned(Handle timer, int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return Plugin_Stop;
	}
	char health[16];
	Titan_FormatNumber(GetEntProp(entity, Prop_Data, "m_iMaxHealth"), health, sizeof(health));
	int fg[4] = { 255, 255, 255, 255 };
	int fx[4] = { 0, 0, 0, 0 };
	SetHudTextParamsEx(-1.0, 0.35, 5.0, fg, fx, 2, 0.5, 0.2, 0.3);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && g_bTankNotifications[client])
		{
			ShowHudText(client, -1, "Tank Inbound: %s HP", health);
		}
	}
	return Plugin_Stop;
}

public void Hook_WearableSpawn(int entity)
{
	SDKUnhook(entity, SDKHook_SpawnPost, Hook_WearableSpawn);
	RequestFrame(Frame_FixVaccinator, EntIndexToEntRef(entity));
}

/**
 * Robot medics drop the vaccinator backpack; robot pyros hide their wearables. Robots only: a
 * human who plays as a robot with the !mm skin changer has a robot model too, and the skin is a
 * wearable that draws the body in place of the hidden player model, so hiding a Robot Pyro's
 * wearables left only the weapon and name in the air (#890).
 */
public void Frame_FixVaccinator(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity <= MaxClients || !IsValidEdict(entity) || !HasEntProp(entity, Prop_Send, "m_hOwnerEntity"))
	{
		return;
	}
	int owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (owner <= 0 || owner > MaxClients || !IsClientInGame(owner) || !IsFakeClient(owner))
	{
		return;
	}
	char playerModel[PLATFORM_MAX_PATH];
	GetClientModel(owner, playerModel, sizeof(playerModel));
	if (StrEqual(playerModel, "models/bots/medic/bot_medic.mdl", false))
	{
		char model[PLATFORM_MAX_PATH];
		GetEntPropString(entity, Prop_Data, "m_ModelName", model, sizeof(model));
		if (GetPlayerWeaponSlot(owner, TFWeaponSlot_Secondary) != -1
			&& StrEqual(model, "models/workshop/weapons/c_models/c_medigun_defense/c_medigun_defensepack.mdl", false))
		{
			RemoveEntity(entity);
		}
	}
	else if (StrEqual(playerModel, "models/bots/pyro/bot_pyro.mdl", false))
	{
		SetEntProp(entity, Prop_Send, "m_fEffects", 32);
	}
}
