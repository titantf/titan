// [TF2] Building Hats 2.0 (Pelipoika, https://forums.alliedmods.net/showthread.php?p=2164412), ported to
// the new syntax so CI builds it with the server's other plugins (titantf/titan#885). Same commands,
// cvars, cookie and configs/buildinghats.cfg. Fixes over 2.0:
//   - Timer_ReHat ran TF2_GetObjectType on a building index after the building was gone ("Entity index
//     N is not an object"), and ParentHatEntity ran GetClientTeam(-1) when the builder had left. The
//     timers now carry entity references, every hat path checks the classname (obj_sentrygun or
//     obj_dispenser) and a builder in game, and the hat skin comes from the building's own team.
//   - The hat list no longer grows by a copy of the config on every map, an empty config puts no hat on,
//     and the effect name is copied with its real size.
//   - #1998: hats are items too. A player's equipped ones, up to three, are on all their buildings instead of the
//     random hat, with their Unusual effects (buildinghats/sets.sp). A player without any keeps the random one.
//     Not in Mann vs. Machine: there only equipped hats show, as the robots need the entities.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <clientprefs>
#include <titan/common/tag>
#include <titan/common/entity>
#include <titan/common/particle>
#include <titan/effect-end>
#undef REQUIRE_PLUGIN
#include <titan/api> // optional: what the player has equipped for their buildings (#1998)
#include <titan/lowperf>
#define REQUIRE_PLUGIN

#define PLUGIN_VERSION "2.1.0"
#define MAX_BUILDINGS 2049
#define EFFECT_LENGTH 36

enum HatKind
{
	Hat_None = 0,
	Hat_Sentry,
	Hat_Dispenser,
	Hat_Teleporter // the player's own hats only (sets.sp)
};

int g_ModelIndex[MAX_BUILDINGS] = {INVALID_STRING_INDEX, ...};
float g_flZOffset[MAX_BUILDINGS];
float g_flModelScale[MAX_BUILDINGS];
char g_strParticle[MAX_BUILDINGS][EFFECT_LENGTH];
int g_hatEnt[MAX_BUILDINGS] = {INVALID_ENT_REFERENCE, ...};
int g_particleEnt[MAX_BUILDINGS] = {INVALID_ENT_REFERENCE, ...};

bool g_bWantsTheH[MAXPLAYERS + 1];
float g_RollCooldown[MAXPLAYERS + 1];

int g_StringTable = INVALID_STRING_TABLE;
// four strings per hat: model path, z offset, model scale, animation
ArrayList g_HatInfo;

static const char g_sParticleList[][] =
{
	"superrare_confetti_green",
	"superrare_confetti_purple",
	"superrare_ghosts",
	"superrare_greenenergy",
	"superrare_purpleenergy",
	"superrare_flies",
	"superrare_burning1",
	"superrare_burning2",
	"superrare_plasma1",
	"superrare_beams1",
	"unusual_storm",
	"unusual_blizzard",
	"unusual_orbit_nutsnbolts",
	"unusual_orbit_fire",
	"unusual_bubbles",
	"unusual_smoking",
	"unusual_steaming",
	"unusual_bubbles_green",
	"unusual_orbit_fire_dark",
	"unusual_storm_knives",
	"unusual_storm_spooky",
	"unusual_zap_yellow",
	"unusual_zap_green",
	"unusual_hearts_bubbling",
	"unusual_crisp_spotlights",
	"unusual_spotlights",
	"unusual_robot_holo_glow_green",
	"unusual_robot_holo_glow_orange",
	"unusual_robot_orbit_binary",
	"unusual_robot_orbit_binary2",
	"unusual_robot_orbiting_sparks",
	"unusual_robot_orbiting_sparks2",
	"unusual_robot_radioactive",
	"unusual_robot_time_warp",
	"unusual_robot_time_warp2",
	"unusual_robot_radioactive2",
	"unusual_spellbook_circle_purple",
	"unusual_spellbook_circle_green",
	"unusual_souls_purple_parent",
	"unusual_souls_green_parent"
};

ConVar g_hCvarVersion;
ConVar g_hCvarEnabled;
ConVar g_hCvarUnusualChance;
ConVar g_hCvarRerollCooldown;
bool g_bCvarEnabled;
float g_flCvarUnusualChance;
int g_CvarRerollCooldown;

Menu g_hParticleMenu;
Cookie g_hClientCookie;

public Plugin myinfo =
{
	name = "[TF2] Building Hats",
	author = "Pelipoika",
	description = "Ain't that a cute little gun?",
	version = PLUGIN_VERSION,
	url = "https://forums.alliedmods.net/showthread.php?p=2164412#post2164412"
};

public void OnPluginStart()
{
	g_hCvarVersion = CreateConVar("sm_bhats_version", PLUGIN_VERSION, "Current Building Hats Version", FCVAR_SPONLY|FCVAR_REPLICATED|FCVAR_NOTIFY);
	g_hCvarEnabled = CreateConVar("sm_bhats_enabled", "1.0", "Enable Hats on Buildings \n 0 = Disabled \n 1 = Enabled", _, true, 0.0, true, 1.0);
	g_hCvarUnusualChance = CreateConVar("sm_bhats_unusualchance", "0.1", "Chance for a building to get an unusual effect on it's hat upon being built. 0.1 = 10%", _, true, 0.0);
	g_hCvarRerollCooldown = CreateConVar("sm_bhats_rollcooldown", "20", "Hat reroll cooldown (in seconds)", _, true, 0.0);
	g_hCvarEnabled.AddChangeHook(OnConVarChange);
	g_hCvarUnusualChance.AddChangeHook(OnConVarChange);
	g_hCvarRerollCooldown.AddChangeHook(OnConVarChange);

	HookEvent("player_builtobject", Event_PlayerBuiltObject);
	HookEvent("player_upgradedobject", Event_UpgradeObject);
	HookEvent("player_dropobject", Event_DropObject);
	HookEvent("player_carryobject", Event_PickupObject);

	g_StringTable = FindStringTable("modelprecache");
	g_HatInfo = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));

	g_hClientCookie = new Cookie("BuildingHats", "sm_bhats_enabled", CookieAccess_Private);

	RegAdminCmd("sm_buildinghats", Command_iDontWantHatsOnMyThings, 0);
	RegAdminCmd("sm_bhats_reloadconfig", Command_Parse, ADMFLAG_CONFIG);
	RegAdminCmd("sm_rerollhat", Command_RerollHats, 0);
	RegAdminCmd("sm_buildinghateffect", Command_ChooseBuildingEffect, ADMFLAG_CHEATS);

	AutoExecConfig(true);
	Set_Init();

	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i))
		{
			g_bWantsTheH[i] = true;
		}
	}
}

public void OnConfigsExecuted()
{
	g_hCvarVersion.SetString(PLUGIN_VERSION);
	ReadConVars();
	Set_MapReady();
	ParseConfigurations();

	delete g_hParticleMenu;
	g_hParticleMenu = new Menu(Menu_SetEffect);
	g_hParticleMenu.SetTitle("[Building Hats] Hat Effects");
	for (int i = 0; i < sizeof(g_sParticleList); i++)
	{
		g_hParticleMenu.AddItem(g_sParticleList[i], g_sParticleList[i]);
	}
	g_hParticleMenu.ExitBackButton = false;
}

public void OnClientAuthorized(int client, const char[] auth)
{
	g_bWantsTheH[client] = true;
	g_RollCooldown[client] = 0.0;
}

public void OnClientCookiesCached(int client)
{
	char sValue[8];
	g_hClientCookie.Get(client, sValue, sizeof(sValue));
	g_bWantsTheH[client] = sValue[0] == '\0' || StringToInt(sValue) != 0;
}

public void OnMapEnd()
{
	delete g_hParticleMenu;
	Titan_EffectsLogMap();
}

/** A building goes: the effects on it end first, or their sparks stay (#4448). */
public void OnEntityDestroyed(int entity)
{
	char classname[8];
	if (entity > MaxClients && entity < MAX_BUILDINGS && GetEntityClassname(entity, classname, sizeof(classname))
		&& strncmp(classname, "obj_", 4) == 0)
	{
		Titan_EndEffectsUnder(entity);
	}
}

public void OnConVarChange(ConVar convar, const char[] oldValue, const char[] newValue)
{
	ReadConVars();
}

void ReadConVars()
{
	g_bCvarEnabled = g_hCvarEnabled.BoolValue;
	g_flCvarUnusualChance = g_hCvarUnusualChance.FloatValue;
	g_CvarRerollCooldown = g_hCvarRerollCooldown.IntValue;
}

bool IsValidClient(int client)
{
	return client >= 1 && client <= MaxClients && IsClientInGame(client);
}

// Hat_Sentry or Hat_Dispenser for a live building that wears hats, else Hat_None. The classname check
// keeps an index whose building is gone (now another entity) away from the building props.
HatKind GetHatKind(int entity)
{
	if (entity <= MaxClients || entity >= MAX_BUILDINGS || !IsValidEntity(entity))
	{
		return Hat_None;
	}
	char classname[32];
	if (!GetEntityClassname(entity, classname, sizeof(classname)))
	{
		return Hat_None;
	}
	if (StrEqual(classname, "obj_sentrygun"))
	{
		return Hat_Sentry;
	}
	if (StrEqual(classname, "obj_dispenser"))
	{
		return Hat_Dispenser;
	}
	return Hat_None;
}

// The building's builder when that player is still in game, else 0.
int GetBuilder(int building)
{
	int builder = GetEntPropEnt(building, Prop_Send, "m_hBuilder");
	return IsValidClient(builder) ? builder : 0;
}

bool IsPlacedBy(int building, int client)
{
	return GetEntPropEnt(building, Prop_Send, "m_hBuilder") == client
		&& GetEntProp(building, Prop_Send, "m_bPlacing") == 0
		&& GetEntProp(building, Prop_Send, "m_bCarried") == 0;
}

void KillHat(int building)
{
	if (IsValidEntity(g_hatEnt[building]))
	{
		AcceptEntityInput(g_hatEnt[building], "Kill");
	}
	g_hatEnt[building] = INVALID_ENT_REFERENCE;
}

void KillParticle(int building)
{
	Titan_EndEffect(EntRefToEntIndex(g_particleEnt[building]));
	g_particleEnt[building] = INVALID_ENT_REFERENCE;
}

// Points the next SetParentAttachment at the building's hat spot.
void SetHatAttachment(int building, HatKind kind)
{
	if (kind == Hat_Sentry && GetEntProp(building, Prop_Send, "m_iUpgradeLevel") >= 3)
	{
		SetVariantString("rocket_r");
	}
	else
	{
		SetVariantString("build_point_0");
	}
}

void AddLevelOffset(int building, HatKind kind, float pos[3])
{
	int level = GetEntProp(building, Prop_Send, "m_iUpgradeLevel");
	if (kind == Hat_Dispenser)
	{
		pos[2] += 13.0;	// on top of the dispenser
		if (level == 3)
		{
			pos[2] += 8.0;	// level 3 dispenser
		}
	}
	else if (level == 3)
	{
		pos[2] += 6.5;	// level 3 sentry: on top of the rocket pod
		pos[0] -= 11.0;
	}
}

// Starts an effect at the building's hat spot; returns its reference.
int SpawnParticle(int building, HatKind kind, const char[] effect)
{
	int particle = CreateEntityByName("info_particle_system");
	if (!IsValidEdict(particle))
	{
		return INVALID_ENT_REFERENCE;
	}
	DispatchKeyValue(particle, "effect_name", effect);
	DispatchSpawn(particle);

	SetVariantString("!activator");
	AcceptEntityInput(particle, "SetParent", building);
	ActivateEntity(particle);
	SetHatAttachment(building, kind);
	AcceptEntityInput(particle, "SetParentAttachment", building);

	float pos[3];
	GetEntPropVector(particle, Prop_Send, "m_vecOrigin", pos);
	AddLevelOffset(building, kind, pos);
	SetEntPropVector(particle, Prop_Send, "m_vecOrigin", pos);
	AcceptEntityInput(particle, "start");
	Sight_Hook(particle, true);
	return EntIndexToEntRef(particle);
}

public Action Command_ChooseBuildingEffect(int client, int args)
{
	if (IsValidClient(client))
	{
		if (g_hParticleMenu == null)
		{
			PrintToConsole(client, "ERROR: Unable to open Menu.");
		}
		else
		{
			g_hParticleMenu.Display(client, MENU_TIME_FOREVER);
		}
	}
	return Plugin_Handled;
}

public int Menu_SetEffect(Menu menu, MenuAction action, int param1, int param2)
{
	if (action != MenuAction_Select || !IsValidClient(param1))
	{
		return 0;
	}
	char info[EFFECT_LENGTH];
	menu.GetItem(param2, info, sizeof(info));

	int building = -1;
	bool changed;
	while ((building = FindEntityByClassname(building, "obj_*")) != -1)
	{
		HatKind kind = GetHatKind(building);
		if (kind == Hat_None || Set_Has(building) || !IsPlacedBy(building, param1))
		{
			continue;
		}
		changed = true;
		KillParticle(building);
		g_particleEnt[building] = SpawnParticle(building, kind, info);
		if (g_particleEnt[building] != INVALID_ENT_REFERENCE)
		{
			strcopy(g_strParticle[building], sizeof(g_strParticle[]), info);
		}
	}
	if (!changed)
	{
		PrintToChat(param1, TITAN_TAG ... "You have no building that can take an effect.");
	}
	menu.DisplayAt(param1, menu.Selection, MENU_TIME_FOREVER);
	return 0;
}

public Action Command_RerollHats(int client, int args)
{
	if (!IsValidClient(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "This command is for players in the game.");
		return Plugin_Handled;
	}
	if (!CheckCommandAccess(client, "sm_buildinghats_access", 0))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "You do not have access to this command.");
		return Plugin_Handled;
	}
	if (!g_bWantsTheH[client])
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Building Hats are off. Type !buildinghats to turn them on.");
		return Plugin_Handled;
	}
	if (Set_Wanted(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Your buildings wear the hats of your Loadout. Take them off to get random ones.");
		return Plugin_Handled;
	}
	if (Set_OnlyOwn())
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "No random hats in Mann vs. Machine. Pick hats for your buildings in your Loadout on titan.tf.");
		return Plugin_Handled;
	}
	if (g_RollCooldown[client] >= GetTickedTime())
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Please wait %.1f seconds!", g_RollCooldown[client] - GetTickedTime());
		return Plugin_Handled;
	}

	int building = -1;
	int count = 0;
	while ((building = FindEntityByClassname(building, "obj_*")) != -1)
	{
		if (GetHatKind(building) == Hat_None || !IsPlacedBy(building, client))
		{
			continue;
		}
		count++;
		g_ModelIndex[building] = INVALID_STRING_INDEX;
		g_flZOffset[building] = 0.0;
		g_flModelScale[building] = 0.0;
		g_strParticle[building][0] = '\0';
		KillHat(building);
		KillParticle(building);
		CreateTimer(0.1, Timer_ReHat, EntIndexToEntRef(building));
	}
	if (count == 0)
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "You have no building that can wear a hat.");
		return Plugin_Handled;
	}
	g_RollCooldown[client] = GetTickedTime() + float(g_CvarRerollCooldown);
	ReplyToCommand(client, TITAN_TAG_PLAIN ... "Your buildings get new hats.");
	return Plugin_Handled;
}

public Action Command_iDontWantHatsOnMyThings(int client, int args)
{
	if (!IsValidClient(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "This command is for players in the game.");
		return Plugin_Handled;
	}
	if (!CheckCommandAccess(client, "sm_buildinghats_access", 0))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "You do not have access to this command.");
		return Plugin_Handled;
	}
	if (!g_bWantsTheH[client])
	{
		g_hClientCookie.Set(client, "1");
		g_bWantsTheH[client] = true;
		PrintToChat(client, TITAN_TAG ... "Building Hats: on"); // sets.sp puts their own hats on again
		int bare = -1;
		while ((bare = FindEntityByClassname(bare, "obj_*")) != -1)
		{
			if (GetHatKind(bare) != Hat_None && IsPlacedBy(bare, client))
			{
				CreateTimer(0.1, Timer_ReHat, EntIndexToEntRef(bare)); // a random one, when they have none of their own
			}
		}
		return Plugin_Handled;
	}

	g_hClientCookie.Set(client, "0");
	g_bWantsTheH[client] = false;
	PrintToChat(client, TITAN_TAG ... "Building Hats: off");

	int building = -1;
	while ((building = FindEntityByClassname(building, "obj_*")) != -1)
	{
		HatKind kind = GetHatKind(building);
		if (kind == Hat_None || GetEntPropEnt(building, Prop_Send, "m_hBuilder") != client)
		{
			continue;
		}
		KillHat(building);
		KillParticle(building);
		if (kind == Hat_Sentry && GetEntProp(building, Prop_Send, "m_bMiniBuilding"))
		{
			SetVariantInt(0);
			AcceptEntityInput(building, "SetBodyGroup");
		}
	}
	return Plugin_Handled;
}

public Action Command_Parse(int client, int args)
{
	ReplyToCommand(client, "[Building Hats] Reloading config...");
	ParseConfigurations();
	return Plugin_Handled;
}

public void Event_PickupObject(Event event, const char[] name, bool dontBroadcast)
{
	if (!IsValidClient(GetClientOfUserId(event.GetInt("userid"))))
	{
		return;
	}
	int building = event.GetInt("index");
	Set_Soon(building);
	if (GetHatKind(building) == Hat_None)
	{
		return;
	}
	if (IsValidEntity(g_hatEnt[building]))
	{
		AcceptEntityInput(g_hatEnt[building], "TurnOff");
	}
	KillParticle(building); // Event_DropObject makes it again
}

public void Event_DropObject(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bCvarEnabled)
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!IsValidClient(client) || !g_bWantsTheH[client] || !CheckCommandAccess(client, "sm_buildinghats_access", 0))
	{
		return;
	}
	int building = event.GetInt("index");
	Set_Soon(building);
	HatKind kind = GetHatKind(building);
	if (kind == Hat_None)
	{
		return;
	}
	if (kind == Hat_Sentry && GetEntProp(building, Prop_Send, "m_bMiniBuilding"))
	{
		SetVariantInt(2);
		AcceptEntityInput(building, "SetBodyGroup");
		CreateTimer(2.0, Timer_TurnTheLightsOff, EntIndexToEntRef(building));
	}
	if (IsValidEntity(g_hatEnt[building]))
	{
		AcceptEntityInput(g_hatEnt[building], "TurnOn");
	}
	if (IsValidEntity(g_hatEnt[building]) && !IsValidEntity(g_particleEnt[building]) && g_strParticle[building][0] != '\0')
	{
		g_particleEnt[building] = SpawnParticle(building, kind, g_strParticle[building]);
	}
}

public void Event_UpgradeObject(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bCvarEnabled)
	{
		return;
	}
	int building = event.GetInt("index");
	Set_Upgraded(building);
	HatKind kind = GetHatKind(building);
	if (kind == Hat_None)
	{
		return;
	}
	int builder = GetBuilder(building);
	if (builder == 0 || !g_bWantsTheH[builder] || !CheckCommandAccess(builder, "sm_buildinghats_access", 0))
	{
		return;
	}
	if (!Set_Wanted(builder) && (kind == Hat_Sentry || GetEntProp(building, Prop_Send, "m_iUpgradeLevel") == 2))
	{
		KillHat(building);
		KillParticle(building);
		CreateTimer(2.0, Timer_ReHat, EntIndexToEntRef(building));
	}
}

public Action Timer_ReHat(Handle timer, int ref)
{
	if (!g_bCvarEnabled)
	{
		return Plugin_Stop;
	}
	int building = EntRefToEntIndex(ref);
	HatKind kind = GetHatKind(building);
	if (kind == Hat_None || IsValidEntity(g_hatEnt[building]))
	{
		return Plugin_Stop;	// gone, or it has a hat again already
	}
	int builder = GetBuilder(building);
	if (builder == 0 || !g_bWantsTheH[builder] || Set_Wanted(builder))
	{
		return Plugin_Stop;	// the builder left, turned hats off, or has hats of their own
	}

	char strPath[PLATFORM_MAX_PATH], strAnima[128];
	float offset, scale;
	if (PickHat(strPath, sizeof(strPath), offset, scale, strAnima, sizeof(strAnima)))
	{
		ParentHatEntity(building, builder, kind, strPath, offset, scale, strAnima);
	}
	return Plugin_Stop;
}

public void Event_PlayerBuiltObject(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bCvarEnabled)
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!IsValidClient(client) || !g_bWantsTheH[client] || !CheckCommandAccess(client, "sm_buildinghats_access", 0))
	{
		return;
	}
	int building = event.GetInt("index");
	Set_Soon(building);
	HatKind kind = GetHatKind(building);
	if (kind == Hat_None || GetEntProp(building, Prop_Send, "m_bCarryDeploy"))
	{
		return;
	}

	// a new building: forget what the last one at this index wore
	g_ModelIndex[building] = INVALID_STRING_INDEX;
	g_flZOffset[building] = 0.0;
	g_flModelScale[building] = 0.0;
	g_strParticle[building][0] = '\0';
	KillHat(building);
	KillParticle(building);

	char strPath[PLATFORM_MAX_PATH], strAnima[128];
	float offset, scale;
	bool own = Set_Wanted(client); // its hats are sets.sp's
	if (!own && !PickHat(strPath, sizeof(strPath), offset, scale, strAnima, sizeof(strAnima)))
	{
		return;
	}
	if (kind == Hat_Sentry && GetEntProp(building, Prop_Send, "m_bMiniBuilding"))
	{
		SetVariantInt(2);
		AcceptEntityInput(building, "SetBodyGroup");
		CreateTimer(3.0, Timer_TurnTheLightsOff, EntIndexToEntRef(building));
	}
	if (!own)
	{
		ParentHatEntity(building, client, kind, strPath, offset, scale, strAnima);
	}
}

public Action Timer_TurnTheLightsOff(Handle timer, int ref)
{
	if (!g_bCvarEnabled)
	{
		return Plugin_Stop;
	}
	int building = EntRefToEntIndex(ref);
	if (GetHatKind(building) == Hat_Sentry)
	{
		SetVariantInt(2);
		AcceptEntityInput(building, "SetBodyGroup");
	}
	return Plugin_Stop;
}

// A random hat of the config; false when the config has none, or in Mann vs. Machine.
bool PickHat(char[] path, int pathLen, float &offset, float &scale, char[] anim, int animLen)
{
	int count = g_HatInfo.Length / 4;
	if (count == 0 || Set_OnlyOwn())
	{
		return false;
	}
	int index = GetRandomInt(0, count - 1) * 4;
	char value[16];
	g_HatInfo.GetString(index, path, pathLen);
	g_HatInfo.GetString(index + 1, value, sizeof(value));
	offset = StringToFloat(value);
	g_HatInfo.GetString(index + 2, value, sizeof(value));
	scale = StringToFloat(value);
	g_HatInfo.GetString(index + 3, anim, animLen);
	return true;
}

// Puts the hat (the building's earlier one if it had one) on `entity`, built by `builder` (in game).
void ParentHatEntity(int entity, int builder, HatKind kind, const char[] smodel, float flZOffset, float flModelScale, const char[] strAnimation)
{
	char strModelPath[PLATFORM_MAX_PATH];
	if (g_ModelIndex[entity] != INVALID_STRING_INDEX && g_StringTable != INVALID_STRING_TABLE)
	{
		ReadStringTable(g_StringTable, g_ModelIndex[entity], strModelPath, sizeof(strModelPath));
	}
	if (strModelPath[0] == '\0')
	{
		g_ModelIndex[entity] = PrecacheModel(smodel);
		strcopy(strModelPath, sizeof(strModelPath), smodel);
	}

	int prop = CreateEntityByName("prop_dynamic_override");
	if (!IsValidEntity(prop))
	{
		return;
	}
	DispatchKeyValue(prop, "model", strModelPath);
	SetEntPropFloat(prop, Prop_Send, "m_flModelScale", g_flModelScale[entity] != 0.0 ? g_flModelScale[entity] : flModelScale);
	DispatchSpawn(prop);
	AcceptEntityInput(prop, "Enable");
	int team = GetEntProp(entity, Prop_Send, "m_iTeamNum");
	SetEntProp(prop, Prop_Send, "m_nSkin", team == 3 ? 1 : 0);	// red 0, blue 1

	SetVariantString("!activator");
	AcceptEntityInput(prop, "SetParent", entity);
	SetHatAttachment(entity, kind);
	AcceptEntityInput(prop, "SetParentAttachment", entity);

	float pPos[3], pAng[3];
	GetEntPropVector(prop, Prop_Send, "m_vecOrigin", pPos);
	GetEntPropVector(prop, Prop_Send, "m_angRotation", pAng);

	if (strAnimation[0] != '\0' && !StrEqual(strAnimation, "default", false))
	{
		SetVariantString(strAnimation);
		AcceptEntityInput(prop, "SetAnimation");
		SetVariantString(strAnimation);
		AcceptEntityInput(prop, "SetDefaultAnimation");
	}

	pPos[2] += g_flZOffset[entity] != 0.0 ? g_flZOffset[entity] : flZOffset;
	if (kind == Hat_Dispenser)
	{
		pAng[1] += 180.0;	// face the builder
	}
	AddLevelOffset(entity, kind, pPos);
	SetEntPropVector(prop, Prop_Send, "m_vecOrigin", pPos);
	SetEntPropVector(prop, Prop_Send, "m_angRotation", pAng);

	g_hatEnt[entity] = EntIndexToEntRef(prop);
	Sight_Hook(prop, false);
	if (g_flZOffset[entity] == 0.0)
	{
		g_flZOffset[entity] = flZOffset;
	}
	if (g_flModelScale[entity] == 0.0)
	{
		g_flModelScale[entity] = flModelScale;
	}

	if (IsValidEntity(g_particleEnt[entity]) || !CheckCommandAccess(builder, "sm_buildinghats_unusuals", 0))
	{
		return;
	}
	// The building keeps its effect through upgrades and rerolls of the effect menu; a new roll
	// happens only on a level 1 building.
	char effect[EFFECT_LENGTH];
	strcopy(effect, sizeof(effect), g_strParticle[entity]);
	if (effect[0] == '\0' && GetEntProp(entity, Prop_Send, "m_iUpgradeLevel") <= 1
		&& (g_flCvarUnusualChance >= 1.0 || GetRandomFloat(0.0, 1.0) <= g_flCvarUnusualChance))
	{
		strcopy(effect, sizeof(effect), g_sParticleList[GetRandomInt(0, sizeof(g_sParticleList) - 1)]);
	}
	if (effect[0] == '\0')
	{
		return;
	}
	g_particleEnt[entity] = SpawnParticle(entity, kind, effect);
	if (g_particleEnt[entity] != INVALID_ENT_REFERENCE)
	{
		strcopy(g_strParticle[entity], sizeof(g_strParticle[]), effect);
	}
}

void ParseConfigurations()
{
	g_HatInfo.Clear();
	if (Set_OnlyOwn())
	{
		return; // nobody gets one: no models to load
	}

	char strPath[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, strPath, sizeof(strPath), "configs/buildinghats.cfg");
	LogMessage("[Building Hats] Executing configuration file %s", strPath);
	if (!FileExists(strPath, true))
	{
		return;
	}

	KeyValues kv = new KeyValues("TF2_Buildinghats");
	if (!kv.ImportFromFile(strPath))
	{
		delete kv;
		SetFailState("[Building Hats] Error while parsing the configuration file.");
	}
	if (kv.GotoFirstSubKey())
	{
		do
		{
			char strMpath[PLATFORM_MAX_PATH], strOffz[16], strScale[16], strAnima[128];
			kv.GetString("modelpath", strMpath, sizeof(strMpath));
			kv.GetString("offset", strOffz, sizeof(strOffz));
			kv.GetString("modelscale", strScale, sizeof(strScale));
			kv.GetString("animation", strAnima, sizeof(strAnima));
			if (strMpath[0] == '\0')
			{
				continue;
			}
			PrecacheModel(strMpath);
			g_HatInfo.PushString(strMpath);
			g_HatInfo.PushString(strOffz);
			g_HatInfo.PushString(strScale);
			g_HatInfo.PushString(strAnima);
		}
		while (kv.GotoNextKey());
	}
	delete kv;
}

// How Unusual effects are read and where they play is titan-hud's (#1449).
#include <../titan-hud/unusual_data.sp>
#include <../titan-hud/unusual-pure.sp>
#include <titan/minihats-worn>
#include "buildinghats/stands.sp"
#include "buildinghats/sets.sp"
#include "buildinghats/sight.sp"
