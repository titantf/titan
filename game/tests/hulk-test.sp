// Runs Mega Hulk and Royal Titan of titan-consumables on bots, for game/tests/hulk.sh (titantf/titan#1906). Never on a
// live server. The size, the power and the look are the plugin's own files; the slots and the shop are stand-ins that the
// test drives, and the bots get made-up cosmetics, as they have no TF2 backpack.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <tf2attributes>
#include <titan/hidden>
#include <titan/common/number>
#include <titan/common/entity>
#include <titan/common/particle>

#define GIANT_FUNCTION "Item_GiantYourself"
#define ROYALTITAN_FUNCTION "Item_RoyalTitan"
#define MEGAHULK_FUNCTION "Item_MegaHulk"
#define TITAN_CHAT_NAME_BYTES 200
#define FIRE_SECONDS 6.0
#define BODY_HIDDEN 6 // m_nRenderFX of a player whose own model a skin hides

/** The made-up cosmetics: a plain hat, a painted one, a skin over the hidden body, and one that titan-cosmetics hides. */
enum
{
	Dress_Hat = 0,
	Dress_Painted,
	Dress_Skin,
	Dress_Unseen,
	Dress_Count
}
#define DRESS_ID 4240 // m_iItemIDLow of the first one
#define DRESS_ITEM 30601

bool g_bAttrib = true;
/** Off: the wait of the item is over whatever the clock says. */
bool g_bWait = true;
Handle g_hEquip;
float g_flFireUntil[MAXPLAYERS + 1];
float g_flNextAttack[MAXPLAYERS + 1];
int g_iFireSlot[MAXPLAYERS + 1];
int g_iSwings;
int g_iRockets;
float g_flRocketDamage;
int g_iDamageOffset;

int Spectacle_WaitLeft(int at, int wait)
{
	int left = at == 0 || !g_bWait ? 0 : at + wait - GetTime();
	return left > 0 ? left : 0;
}
void Cons_PrintCooldown(int client, const char[] name, int left) { LogMessage("Hulk test: told %d: %s has to wait %d seconds", client, name, left); }
void TitanChat_StyledName(int client, char[] buffer, int maxlen) { GetClientName(client, buffer, maxlen); }
void Titan_PrintPlain(int client, const char[] format, any ...)
{
	char text[254];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("Hulk test: told %d: %s", client, text);
}
void Titan_PrintPlainAll(const char[] format, any ...)
{
	char text[254];
	VFormat(text, sizeof(text), format, 2);
	LogMessage("Hulk test: told all: %s", text);
}
int Player_CreateLight(int client, int color)
{
	int light = CreateEntityByName("light_dynamic");
	DispatchKeyValue(light, "_light", color == 2 ? "0 255 0" : "255 0 0");
	DispatchSpawn(light);
	SetVariantString("!activator");
	AcceptEntityInput(light, "SetParent", client);
	return light;
}

#include "titan-consumables/giant.sp"
#include "titan-consumables/colossus.sp"
#include "titan-consumables/colossus_look.sp"

public Plugin myinfo = { name = "hulk test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	GameData conf = new GameData("tf2.titan");
	StartPrepSDKCall(SDKCall_Player);
	PrepSDKCall_SetFromConf(conf, SDKConf_Virtual, "CTFPlayer::EquipWearable");
	PrepSDKCall_AddParameter(SDKType_CBaseEntity, SDKPass_Pointer);
	g_hEquip = EndPrepSDKCall();
	delete conf;
	g_iDamageOffset = FindSendPropInfo("CTFProjectile_Rocket", "m_iDeflected") + 4;
	Giant_Init();
	RegServerCmd("hk_dress", Command_Dress);
	RegServerCmd("hk_use", Command_Use);
	RegServerCmd("hk_state", Command_State);
	RegServerCmd("hk_fire", Command_Fire);
	RegServerCmd("hk_heal", Command_Heal);
	RegServerCmd("hk_hide", Command_Hide);
	RegServerCmd("hk_supply", Command_Act);
	RegServerCmd("hk_own", Command_Own);
	RegServerCmd("hk_wait", Command_Wait);
	RegServerCmd("hk_round", Command_Round);
	RegServerCmd("hk_die", Command_Act);
	RegServerCmd("hk_respawn", Command_Act);
	RegServerCmd("hk_team", Command_Act);
	RegServerCmd("hk_kick", Command_Act);
	RegServerCmd("hk_unload", Command_Unload);
}

public void OnMapStart()
{
	Giant_Precache();
}

public void OnConfigsExecuted()
{
	LogMessage("Hulk test: ready.");
}

public void OnClientDisconnect(int client)
{
	Giant_ResetClient(client);
	g_flFireUntil[client] = 0.0;
}

/** The bot of the class in the command's first argument, dead or alive. */
int Bot()
{
	char key[16];
	GetCmdArg(1, key, sizeof(key));
	TFClassType class = TF2_GetClass(key);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsClientSourceTV(client) && GetClientTeam(client) > 1 && TF2_GetPlayerClass(client) == class)
		{
			return client;
		}
	}
	LogMessage("Hulk test: no bot of class %s", key);
	return 0;
}

/** Puts the bot at a health or ammo kit with room for a giant, each bot at another one. */
void ToOpen(int client)
{
	static const char kits[][] = { "item_healthkit_*", "item_ammopack_*" };
	int skip = client % 3;
	float pos[3], open[3];
	for (int i = 0; i < sizeof(kits); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, kits[i])) != -1)
		{
			GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
			TeleportEntity(client, pos, NULL_VECTOR, { 0.0, 0.0, 0.0 });
			if (Giant_Fits(client, 2.25))
			{
				open = pos;
				if (skip-- == 0)
				{
					return;
				}
			}
		}
	}
	TeleportEntity(client, open, NULL_VECTOR, { 0.0, 0.0, 0.0 }); // the last one with room
}

/** hk_use soldier Item_...: as a press of the slot's key whose consume went through. */
public Action Command_Use(int args)
{
	int client = Bot();
	char fn[48];
	GetCmdArg(2, fn, sizeof(fn));
	int kind = Giant_Kind(fn);
	if (!client || kind == -1)
	{
		return Plugin_Handled;
	}
	if (IsPlayerAlive(client) && !Giant_Resized(client))
	{
		ToOpen(client);
	}
	bool usable = Giant_CheckUsable(client, kind);
	bool applied = Giant_Apply(client, kind); // on its own it must refuse the same
	LogMessage("Hulk test: use %s: usable %d applied %d waits %d.", fn, usable, applied, Giant_Waits(fn));
	return Plugin_Handled;
}

int Dress(int client, int which)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && GetEntProp(entity, Prop_Send, "m_iItemIDLow") == DRESS_ID + which)
		{
			return entity;
		}
	}
	return -1;
}

/** hk_dress soldier: the four cosmetics, and the body hidden as titan-cosmetics does for a skin. */
public Action Command_Dress(int args)
{
	int client = Bot();
	if (!client || !IsPlayerAlive(client))
	{
		return Plugin_Handled;
	}
	char model[PLATFORM_MAX_PATH];
	GetClientModel(client, model, sizeof(model));
	for (int which = 0; which < Dress_Count; which++)
	{
		if (Dress(client, which) != -1)
		{
			continue;
		}
		int item = CreateEntityByName("tf_wearable");
		SetEntProp(item, Prop_Send, "m_iItemDefinitionIndex", DRESS_ITEM);
		SetEntProp(item, Prop_Send, "m_bInitialized", 1);
		SetEntProp(item, Prop_Send, "m_iEntityQuality", 6);
		SetEntProp(item, Prop_Send, "m_iEntityLevel", 1);
		DispatchSpawn(item);
		SDKCall(g_hEquip, client, item);
		SetEntProp(item, Prop_Send, "m_bValidatedAttachedEntity", 1);
		SetEntProp(item, Prop_Send, "m_iItemIDLow", DRESS_ID + which);
		if (which == Dress_Painted)
		{
			SetEntityRenderColor(item, 200, 10, 10, 255);
		}
		else if (which == Dress_Skin)
		{
			SetEntityModel(item, model);
			SetEntProp(client, Prop_Send, "m_nRenderFX", BODY_HIDDEN);
		}
		else if (which == Dress_Unseen)
		{
			SetEntityRenderMode(item, RENDER_TRANSCOLOR);
			SetEntityRenderColor(item, 255, 255, 255, 0);
		}
	}
	return Plugin_Handled;
}

void Color(int entity, char[] out, int maxlen)
{
	strcopy(out, maxlen, "-");
	if (entity > 0)
	{
		int r, g, b, a;
		GetEntityRenderColor(entity, r, g, b, a);
		FormatEx(out, maxlen, "%d/%d/%d/%d", r, g, b, a);
	}
}

/** What hangs on the player: outlines, lights and particle effects. */
void Effects(int client, int count[3])
{
	static const char classes[][] = { "tf_glow", "light_dynamic", "info_particle_system" };
	for (int i = 0; i < sizeof(classes); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, classes[i])) != -1)
		{
			count[i] += (i == 0 ? GetEntPropEnt(entity, Prop_Send, "m_hTarget") : GetEntPropEnt(entity, Prop_Data, "m_hMoveParent")) == client ? 1 : 0;
		}
	}
}

/** hk_state soldier: size, health, power, colours and effects as the game has them. */
public Action Command_State(int args)
{
	int client = Bot();
	if (!client)
	{
		return Plugin_Handled;
	}
	static const char powers[][] = { "move speed penalty", "fire rate bonus", "Reload time decreased", "damage bonus" };
	char body[24], dress[Dress_Count][24], power[48], one[12];
	Color(client, body, sizeof(body));
	for (int which = 0; which < Dress_Count; which++)
	{
		Color(Dress(client, which), dress[which], sizeof(dress[]));
	}
	for (int i = 0; i < sizeof(powers); i++)
	{
		char name[32]; // the native wants a text it may change
		strcopy(name, sizeof(name), powers[i]);
		Address found = TF2Attrib_GetByName(client, name);
		strcopy(one, sizeof(one), " -");
		if (found != Address_Null)
		{
			FormatEx(one, sizeof(one), " %.2f", TF2Attrib_GetValue(found));
		}
		StrCat(power, sizeof(power), one);
	}
	int effects[3];
	Effects(client, effects);
	LogMessage("Hulk test: state: alive %d, scale %.2f, health %d, speed %.0f, power%s, body %s, hat %s, painted %s, skin %s, unseen %s, effects %d%d%d.",
		IsPlayerAlive(client), GetEntPropFloat(client, Prop_Send, "m_flModelScale"), GetClientHealth(client), GetEntPropFloat(client, Prop_Send, "m_flMaxspeed"),
		power, body, dress[Dress_Hat], dress[Dress_Painted], dress[Dress_Skin], dress[Dress_Unseen], effects[0], effects[1], effects[2]);
	return Plugin_Handled;
}

/** hk_fire soldier 0 (or 2, with nothing else in hand): attacks for a while, then says how often and how hard. */
public Action Command_Fire(int args)
{
	int client = Bot();
	int slot = GetCmdArgInt(2);
	if (!client || !IsPlayerAlive(client))
	{
		return Plugin_Handled;
	}
	for (int other = 0; other < slot; other++)
	{
		TF2_RemoveWeaponSlot(client, other);
	}
	int weapon = GetPlayerWeaponSlot(client, slot);
	if (weapon == -1)
	{
		LogMessage("Hulk test: no weapon in slot %d", slot);
		return Plugin_Handled;
	}
	SetEntProp(client, Prop_Data, "m_takedamage", 0);
	SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", weapon);
	g_iFireSlot[client] = slot;
	g_flNextAttack[client] = GetEntPropFloat(weapon, Prop_Send, "m_flNextPrimaryAttack");
	g_flFireUntil[client] = GetGameTime() + FIRE_SECONDS;
	g_iSwings = 0;
	g_iRockets = 0;
	g_flRocketDamage = 0.0;
	CreateTimer(FIRE_SECONDS + 0.5, Timer_Fired, client);
	return Plugin_Handled;
}

public Action Timer_Fired(Handle timer, int client)
{
	if (IsClientInGame(client))
	{
		SetEntProp(client, Prop_Data, "m_takedamage", 2);
	}
	LogMessage("Hulk test: fired: %d rockets of %.0f damage, %d swings.", g_iRockets, g_flRocketDamage, g_iSwings);
	return Plugin_Stop;
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "tf_projectile_rocket"))
	{
		g_iRockets++;
		RequestFrame(Frame_Rocket, EntIndexToEntRef(entity));
	}
}

public void Frame_Rocket(int ref)
{
	int rocket = EntRefToEntIndex(ref);
	if (rocket != INVALID_ENT_REFERENCE)
	{
		g_flRocketDamage = GetEntDataFloat(rocket, g_iDamageOffset);
	}
}

/** hk_heal soldier: ten damage, then a heal over it. They may stand on a health kit (ToOpen), which heals the damage at once. */
public Action Command_Heal(int args)
{
	int client = Bot();
	if (client)
	{
		SDKHooks_TakeDamage(client, 0, 0, 10.0);
		CreateTimer(0.3, Timer_Heal, client);
	}
	return Plugin_Handled;
}

public Action Timer_Heal(Handle timer, int client)
{
	if (IsClientInGame(client))
	{
		SetEntityHealth(client, GetClientHealth(client) + 5000);
	}
	return Plugin_Stop;
}

/** hk_hide soldier 1: invisible as with the spell; 0 ends it. */
public Action Command_Hide(int args)
{
	int client = Bot();
	if (client && GetCmdArgInt(2))
	{
		TF2_AddCondition(client, TFCond_Stealthed);
	}
	else if (client)
	{
		TF2_RemoveCondition(client, TFCond_Stealthed);
	}
	return Plugin_Handled;
}

/** hk_own soldier 80000: that much more health of their own, as on a x1000 server; 0 takes it away. */
public Action Command_Own(int args)
{
	int client = Bot();
	if (!client)
	{
		return Plugin_Handled;
	}
	TF2Attrib_RemoveByName(client, "max health additive bonus");
	if (GetCmdArgInt(2) > 0)
	{
		TF2Attrib_SetByName(client, "max health additive bonus", GetCmdArgFloat(2));
	}
	TF2Attrib_ClearCache(client);
	TF2_RegeneratePlayer(client);
	return Plugin_Handled;
}

public Action Command_Wait(int args)
{
	g_bWait = GetCmdArgInt(1) != 0;
	return Plugin_Handled;
}

public Action Command_Round(int args)
{
	Giant_OnRoundEdge(null, "", true);
	return Plugin_Handled;
}

/** hk_supply (as a resupply locker), hk_die, hk_respawn, hk_team and hk_kick, each with a class. */
public Action Command_Act(int args)
{
	int client = Bot();
	char act[16];
	GetCmdArg(0, act, sizeof(act));
	if (!client)
	{
		return Plugin_Handled;
	}
	switch (act[3])
	{
		case 's': TF2_RegeneratePlayer(client);
		case 'r': TF2_RespawnPlayer(client);
		case 't': TF2_ChangeClientTeam(client, GetClientTeam(client) == 2 ? TFTeam_Blue : TFTeam_Red);
		case 'k': KickClient(client);
		case 'd':
		{
			SetEntProp(client, Prop_Data, "m_takedamage", 2);
			SDKHooks_TakeDamage(client, 0, 0, 1000000.0, DMG_GENERIC | DMG_PREVENT_PHYSICS_FORCE);
		}
	}
	return Plugin_Handled;
}

public Action Command_Unload(int args)
{
	Giant_RemoveAll();
	return Plugin_Handled;
}

/** Bots stand still; one that has to attack looks at the sky. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	buttons = 0;
	impulse = 0;
	weapon = 0;
	vel[0] = 0.0;
	vel[1] = 0.0;
	vel[2] = 0.0;
	if (IsPlayerAlive(client) && GetGameTime() < g_flFireUntil[client])
	{
		angles[0] = -80.0;
		TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR); // a bot shoots where its own head looks
		buttons = IN_ATTACK;
	}
	return Plugin_Changed;
}

public void OnPlayerRunCmdPost(int client, int buttons, int impulse, const float vel[3], const float angles[3], int weapon, int subtype, int cmdnum, int tickcount, int seed, const int mouse[2])
{
	int held = GetGameTime() < g_flFireUntil[client] ? GetPlayerWeaponSlot(client, g_iFireSlot[client]) : -1;
	if (held != -1)
	{
		float next = GetEntPropFloat(held, Prop_Send, "m_flNextPrimaryAttack");
		g_iSwings += next > g_flNextAttack[client] ? 1 : 0;
		g_flNextAttack[client] = next;
	}
}
