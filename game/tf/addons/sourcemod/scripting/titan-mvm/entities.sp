// titan-mvm: entity hooks of the legacy titan/event.sp OnEntityCreated that
// belong to MvM: holiday cash models (currency packs), power-up runes that
// land in a spawn room are removed, the hooks of a new tank (its health line is
// in tank-line.sp), and the vaccinator fix for bot medics / pyros.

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
		ScaleAot_TankMade();
		ChaosFx_HookTank(entity);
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
	ScaleAot_TankOut();
	Novus_HookTank(entity);
	ScaleX1000_OnTank(entity);
	ScaleTank_OnTank(entity);
	TankLine_OnTank(entity);
	TankStuck_OnTank(entity);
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
	Titan_StockRobotOf(playerModel, sizeof(playerModel), GetEntProp(owner, Prop_Send, "m_bIsMiniBoss") != 0); // an Australium one (#1711)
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
