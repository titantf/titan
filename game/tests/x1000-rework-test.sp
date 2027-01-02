// The weapon changes of tf2x1000/rework.sp on a real TF2 server, for game/tests/x1000-limits.sh
// (titantf/Weapon-Multipliers#4). Never on a live server. Three bots: a RED one that attacks, a BLU one that is hit and
// a RED teammate.
//
//   rework_run     writes "REW <what> <numbers>" lines in the plugin log, the last one is "REW done"
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2_stocks>
#include <tf2attributes>
#pragma semicolon 1
#pragma newdecls required

#define PLENTY 100000

int g_iRed, g_iBlu, g_iMate;
int g_iStep;
char g_sGive[64];          // the weapon the RED bot gets at its next spawn
int g_iItem, g_iSlot;
int g_iButtons;            // what the RED bot presses
float g_flRelease;         // when it lets go again, 0: never
float g_flAngles[3];
int g_iWorn = -1;          // a wearable made by the test
float g_flRaw;             // damage before tf2x1000 saw it: this plugin loads first, so its hook runs first
bool g_bSelf, g_bHit, g_bStomp, g_bFlare, g_bCola;
float g_flUp;
float g_vSpot[3];         // flat ground with room around and above
int g_iNotes;              // lines of Note so far
GlobalForward g_hAdded;

public Plugin myinfo = { name = "x1000 rework test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	HookEvent("post_inventory_application", Event_Inventory, EventHookMode_Pre);
	RegServerCmd("rework_run", Command_Run);
	g_hAdded = new GlobalForward("TF2_OnConditionAdded", ET_Ignore, Param_Cell, Param_Cell);
}

public void OnClientPutInServer(int client)
{
	SDKHook(client, SDKHook_OnTakeDamage, OnHit);
	SDKHook(client, SDKHook_OnTakeDamagePost, OnHitPost);
}

int Bot(int team, int not = 0)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client != not && IsClientInGame(client) && GetClientTeam(client) == team) return client;
	}
	return 0;
}

int Most(int client) { return GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, client); }

/** Bots have stock weapons only, so this one goes in just before tf2x1000 looks. */
public Action Event_Inventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!client || client != g_iRed || !g_sGive[0]) return Plugin_Continue;
	int weapon = CreateEntityByName(g_sGive);
	SetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex", g_iItem);
	SetEntProp(weapon, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(weapon, Prop_Send, "m_iEntityLevel", 1);
	SetEntProp(weapon, Prop_Send, "m_bInitialized", 1);
	SetEntProp(weapon, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(weapon);
	TF2_RemoveWeaponSlot(client, g_iSlot);
	EquipPlayerWeapon(client, weapon);
	return Plugin_Continue;
}

/** The RED bot comes back as this class with this weapon, in the middle of the map next to the BLU one. */
void Dress(TFClassType class, const char[] classname, int item, int slot, TFClassType other = TFClass_Heavy)
{
	g_iButtons = 0;
	g_flRelease = 0.0;
	strcopy(g_sGive, sizeof(g_sGive), classname);
	g_iItem = item;
	g_iSlot = slot;
	TF2_SetPlayerClass(g_iRed, class);
	TF2_RespawnPlayer(g_iRed);
	TF2_SetPlayerClass(g_iBlu, other);
	TF2_RespawnPlayer(g_iBlu);
	Place(g_iRed, 0.0, 0.0);
	Place(g_iBlu, 55.0, 0.0);
	g_flAngles = view_as<float>({0.0, 0.0, 0.0});
}

void Place(int client, float x, float z)
{
	float at[3];
	at = g_vSpot;
	at[0] += x;
	at[2] += z;
	TeleportEntity(client, at, NULL_VECTOR, view_as<float>({0.0, 0.0, 0.0}));
}

/** Ground near the middle of the map with room for three players side by side and 400 units above. */
bool FindSpot()
{
	float mid[3], from[3], to[3];
	GetEntPropVector(FindEntityByClassname(-1, "team_control_point"), Prop_Send, "m_vecOrigin", mid);
	for (int ring = 0; ring < 8; ring++)
	{
		for (int turn = 0; turn < 12; turn++)
		{
			from[0] = mid[0] + Cosine(turn * 0.5236) * (100.0 + 100.0 * ring);
			from[1] = mid[1] + Sine(turn * 0.5236) * (100.0 + 100.0 * ring);
			from[2] = mid[2] + 60.0;
			to = from;
			to[2] -= 400.0;
			TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, Filter_NoPlayers);
			if (TR_StartSolid() || !TR_DidHit()) continue;
			TR_GetEndPosition(g_vSpot);
			TR_GetPlaneNormal(null, to);
			if (to[2] < 0.99) continue;
			g_vSpot[2] += 2.0;
			to = g_vSpot;
			to[2] += 1.0;
			TR_TraceHullFilter(g_vSpot, to, view_as<float>({-140.0, -40.0, 0.0}), view_as<float>({260.0, 40.0, 500.0}), MASK_PLAYERSOLID, Filter_NoPlayers);
			if (!TR_StartSolid() && !TR_DidHit()) return true;
		}
	}
	return false;
}

public bool Filter_NoPlayers(int entity, int mask) { return entity == 0 || entity > MaxClients; }

/** What the log needs when a check fails. */
void Note(const char[] what)
{
	if (g_iNotes++ > 150) return;
	float red[3], blu[3];
	GetClientAbsOrigin(g_iRed, red);
	GetClientAbsOrigin(g_iBlu, blu);
	int held = GetEntPropEnt(g_iRed, Prop_Send, "m_hActiveWeapon");
	LogMessage("NOTE step=%d %s: red alive=%d at %.0f %.0f %.0f ground=%d item=%d, blu alive=%d at %.0f %.0f %.0f", g_iStep, what,
		IsPlayerAlive(g_iRed), red[0] - g_vSpot[0], red[1] - g_vSpot[1], red[2] - g_vSpot[2], GetEntPropEnt(g_iRed, Prop_Send, "m_hGroundEntity"),
		held > 0 ? GetEntProp(held, Prop_Send, "m_iItemDefinitionIndex") : -1,
		IsPlayerAlive(g_iBlu), blu[0] - g_vSpot[0], blu[1] - g_vSpot[1], blu[2] - g_vSpot[2]);
}

/**
 * SourceMod's own TF2_OnConditionAdded comes from what the server sends to real players (extensions/tf2/conditions.cpp).
 * Here only bots play, so no plugin hears that the taunt began. The test tells them.
 */
public Action Timer_TauntBegan(Handle timer)
{
	if (!TF2_IsPlayerInCondition(g_iRed, TFCond_Taunting)) return Plugin_Stop;
	Call_StartForward(g_hAdded);
	Call_PushCell(g_iRed);
	Call_PushCell(TFCond_Taunting);
	Call_Finish();
	return Plugin_Stop;
}

public Action Timer_TauntNote(Handle timer)
{
	LogMessage("NOTE taunting=%d, mate in the ring=%d health=%d most=%d", TF2_IsPlayerInCondition(g_iRed, TFCond_Taunting),
		TF2_IsPlayerInCondition(g_iMate, TFCond_InHealRadius), GetClientHealth(g_iMate), Most(g_iMate));
	Note("taunt");
	return Plugin_Stop;
}

/** A wearable that this player owns. */
void Wear(int client, int item)
{
	g_iWorn = CreateEntityByName("tf_wearable");
	SetEntProp(g_iWorn, Prop_Send, "m_iItemDefinitionIndex", item);
	SetEntProp(g_iWorn, Prop_Send, "m_bInitialized", 1);
	DispatchSpawn(g_iWorn);
	SetEntPropEnt(g_iWorn, Prop_Send, "m_hOwnerEntity", client);
}

void WearOff()
{
	if (g_iWorn > 0 && IsValidEntity(g_iWorn)) RemoveEntity(g_iWorn);
	g_iWorn = -1;
}

void Hit(float damage, int type, int weapon = -1)
{
	SDKHooks_TakeDamage(g_iBlu, g_iRed, g_iRed, damage, type, weapon, NULL_VECTOR, NULL_VECTOR, false);
}

public Action Command_Run(int args)
{
	g_iRed = Bot(2);
	g_iBlu = Bot(3);
	g_iMate = Bot(2, g_iRed);
	LogMessage("REW bots red=%d blu=%d mate=%d", g_iRed > 0, g_iBlu > 0, g_iMate > 0);
	if (!FindSpot())
	{
		LogMessage("REW no flat ground");
		LogMessage("REW done");
		return Plugin_Handled;
	}
	g_iStep = 0;
	CreateTimer(0.1, Timer_Step);
	return Plugin_Handled;
}

/** One swing of a melee weapon. */
void Swing()
{
	g_iButtons = IN_ATTACK;
	g_flRelease = GetGameTime() + 0.1;
}

void Next(float seconds) { CreateTimer(seconds, Timer_Step); }

public Action Timer_Step(Handle timer)
{
	switch (g_iStep++)
	{
		// Boston Basher: a miss, then a hit
		case 0:
		{
			Dress(TFClass_Scout, "tf_weapon_bat", 325, 2);
			Next(1.0);
		}
		case 1:
		{
			SetEntityHealth(g_iRed, PLENTY);
			SetEntityHealth(g_iBlu, PLENTY);
			g_bSelf = g_bHit = true;
			// TF2 forgives a miss with an enemy within 58 units
			Place(g_iBlu, 200.0, 0.0);
			g_flAngles[1] = 180.0;
			Swing();
			Next(1.5);
		}
		case 2:
		{
			Note("after the miss"); // which throws the bot up
			Place(g_iRed, 0.0, 0.0);
			Place(g_iBlu, 55.0, 0.0);
			g_flAngles[1] = 0.0;
			Swing();
			Next(4.5);
		}
		// Eyelander
		case 3:
		{
			Note("after the hit");
			LogMessage("REW bleed-seen self=%d hit=%d", !g_bSelf, !g_bHit);
			// the own one is over after 5 seconds, the other one goes on
			LogMessage("REW bleed-on self=%d hit=%d", TF2_IsPlayerInCondition(g_iRed, TFCond_Bleeding), TF2_IsPlayerInCondition(g_iBlu, TFCond_Bleeding));
			Address time = TF2Attrib_GetByName(GetPlayerWeaponSlot(g_iRed, 2), "bleeding duration");
			LogMessage("REW bleed-listed time=%.0f map=%.0f", time == Address_Null ? 0.0 : TF2Attrib_GetValue(time), GetGameTime());
			Dress(TFClass_DemoMan, "tf_weapon_sword", 132, 2);
			Next(1.0);
		}
		case 4, 5, 6, 7:
		{
			static const int heads[] = { 0, 1, 4, 9 };
			static int first;
			int i = g_iStep - 5; // of the step that ends now, which set the heads before it
			if (i == 0) first = Most(g_iRed);
			SetEntProp(g_iRed, Prop_Send, "m_iDecapitations", heads[i]);
			DataPack pack;
			CreateDataTimer(1.0, Timer_Heads, pack);
			pack.WriteCell(heads[i]);
			pack.WriteCell(first);
			pack.WriteCell(0);
			Next(1.2);
		}
		case 8:
		{
			Wear(g_iRed, 405);
			DataPack pack;
			CreateDataTimer(1.0, Timer_Heads, pack);
			pack.WriteCell(9);
			pack.WriteCell(0);
			pack.WriteCell(1);
			Next(1.2);
		}
		// a stomp without a weapon, as with the Thermal Thruster
		case 9:
		{
			WearOff();
			Dress(TFClass_Pyro, "", 0, 0);
			Next(1.0);
		}
		case 10:
		{
			SetEntityHealth(g_iRed, PLENTY);
			SetEntityHealth(g_iBlu, PLENTY);
			TF2Attrib_SetByName(g_iRed, "boots falling stomp", 1.0);
			g_bStomp = true;
			float at[3];
			GetClientAbsOrigin(g_iBlu, at);
			at[2] += 300.0;
			TeleportEntity(g_iRed, at, NULL_VECTOR, view_as<float>({0.0, 0.0, -400.0}));
			Next(2.0);
		}
		// Darwin's Danger Shield
		case 11:
		{
			Note("after the stomp");
			TF2Attrib_RemoveByName(g_iRed, "boots falling stomp");
			Dress(TFClass_Pyro, "", 0, 0, TFClass_Sniper);
			Next(1.0);
		}
		case 12:
		{
			Wear(g_iBlu, 231);
			TF2Attrib_SetByName(g_iWorn, "dmg taken from fire reduced", -4.0);
			SetEntityHealth(g_iBlu, 50);
			Hit(10.0, DMG_BURN);
			LogMessage("REW fire health=%d", GetClientHealth(g_iBlu));
			Hit(1000.0, DMG_BURN);
			LogMessage("REW fire-most full=%d", GetClientHealth(g_iBlu) == RoundToFloor(Most(g_iBlu) * 1.5));
			int health = GetClientHealth(g_iBlu);
			Hit(10.0, DMG_BULLET);
			LogMessage("REW fire-not-bullets less=%d", GetClientHealth(g_iBlu) < health);
			WearOff();
			// Phlogistinator
			Dress(TFClass_Pyro, "tf_weapon_flamethrower", 594, 0);
			Next(1.0);
		}
		case 13:
		{
			SetEntityHealth(g_iBlu, PLENTY);
			SetEntPropFloat(g_iRed, Prop_Send, "m_flRageMeter", 10.0);
			Hit(90.0, DMG_BURN, GetPlayerWeaponSlot(g_iRed, 0));
			LogMessage("REW mmmph bar=%d", RoundToNearest(GetEntPropFloat(g_iRed, Prop_Send, "m_flRageMeter")));
			// Crit-a-Cola
			Dress(TFClass_Scout, "tf_weapon_lunchbox_drink", 163, 1);
			Next(1.0);
		}
		case 14:
		{
			SetEntityHealth(g_iBlu, PLENTY);
			g_bCola = true;
			Hit(100.0, DMG_BULLET, GetPlayerWeaponSlot(g_iRed, 0));
			TF2_AddCondition(g_iRed, TFCond_CritCola, 10.0);
			Hit(100.0, DMG_BULLET, GetPlayerWeaponSlot(g_iRed, 0));
			g_bCola = false;
			// Detonator
			Dress(TFClass_Pyro, "tf_weapon_flaregun", 351, 1);
			Next(1.0);
		}
		case 15:
		{
			Place(g_iBlu, 400.0, 0.0);
			g_flAngles[0] = 89.0;
			g_flUp = 0.0;
			g_bFlare = true;
			SetEntProp(g_iRed, Prop_Send, "m_iAmmo", 20, _, GetEntProp(GetPlayerWeaponSlot(g_iRed, 1), Prop_Send, "m_iPrimaryAmmoType"));
			g_iButtons = IN_ATTACK;
			Next(3.0);
		}
		// Amputator
		case 16:
		{
			LogMessage("REW flare-after seen=%d alive=%d thrown=%d", !g_bFlare, IsPlayerAlive(g_iRed), g_flUp > 100.0);
			g_bFlare = false;
			Dress(TFClass_Medic, "tf_weapon_bonesaw", 304, 2);
			TF2_RespawnPlayer(g_iMate);
			Place(g_iMate, -80.0, 0.0);
			Next(1.5);
		}
		case 17:
		{
			TF2Attrib_SetByName(g_iMate, "max health additive bonus", 20000.0);
			Next(0.8);
		}
		case 18:
		{
			SetEntityHealth(g_iMate, 1);
			FakeClientCommand(g_iRed, "taunt");
			CreateTimer(0.1, Timer_TauntBegan);
			CreateTimer(0.3, Timer_TauntNote);
			CreateTimer(1.3, Timer_TauntNote);
			CreateTimer(2.2, Timer_TauntNote);
			Next(2.5);
		}
		case 19:
		{
			int health = GetClientHealth(g_iMate);
			LogMessage("REW taunt health=%d two-pulses=%d", health, health >= 5001 && health < 5400);
			LogMessage("REW done");
		}
	}
	return Plugin_Stop;
}

public Action Timer_Heads(Handle timer, DataPack pack)
{
	static int before;
	pack.Reset();
	int heads = pack.ReadCell();
	int first = pack.ReadCell();
	if (first) before = first;
	LogMessage("REW heads=%d boots=%d more=%d", heads, pack.ReadCell(), Most(g_iRed) - before);
	return Plugin_Stop;
}

public Action OnHit(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float force[3], float position[3], int custom)
{
	g_flRaw = damage;
	return Plugin_Continue;
}

public void OnHitPost(int victim, int attacker, int inflictor, float damage, int damagetype, int weapon, const float force[3], const float position[3], int custom)
{
	if (g_iStep && g_iStep < 12 && custom != TF_CUSTOM_BLEEDING)
	{
		char what[96];
		FormatEx(what, sizeof(what), "hit %s by %s raw=%.0f damage=%.0f custom=%d", victim == g_iRed ? "red" : "blu", attacker == g_iRed ? "red" : attacker == g_iBlu ? "blu" : "other", g_flRaw, damage, custom);
		Note(what);
	}
	if (custom == TF_CUSTOM_BLEEDING && attacker == g_iRed)
	{
		if (victim == g_iRed && g_bSelf)
		{
			g_bSelf = false;
			LogMessage("REW bleed-own raw=%.0f damage=%.0f", g_flRaw, damage);
		}
		else if (victim == g_iBlu && g_bHit)
		{
			g_bHit = false;
			LogMessage("REW bleed raw=%.0f damage=%.0f", g_flRaw, damage);
		}
	}
	else if (custom == TF_CUSTOM_BOOTS_STOMP && g_bStomp)
	{
		g_bStomp = false;
		LogMessage("REW stomp weapon=%d times=%.1f", weapon > 0, damage / g_flRaw);
	}
	else if (custom == TF_CUSTOM_FLARE_EXPLOSION && victim == g_iRed && g_bFlare)
	{
		g_bFlare = false;
		g_iButtons = 0;
		RequestFrame(Frame_Flare);
	}
	else if (g_bCola && victim == g_iBlu)
	{
		LogMessage("REW cola on=%d damage=%.0f", TF2_IsPlayerInCondition(g_iRed, TFCond_CritCola), damage);
	}
}

void Frame_Flare(any data)
{
	LogMessage("REW flare full=%d", FloatAbs(GetClientHealth(g_iRed) - Most(g_iRed) * 1.5) < 5.0);
}

public void OnGameFrame()
{
	if (g_iStep != 16 || !IsClientInGame(g_iRed)) return;
	float speed[3];
	GetEntPropVector(g_iRed, Prop_Data, "m_vecAbsVelocity", speed);
	if (speed[2] > g_flUp) g_flUp = speed[2];
}

/** The bots do nothing but what the test wants. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!IsFakeClient(client) || !g_iStep) return Plugin_Continue; // x1000-limits-test.sp has the bots first
	buttons = 0;
	impulse = 0;
	weapon = 0;
	vel[0] = vel[1] = vel[2] = 0.0;
	if (client != g_iRed) return Plugin_Changed;
	angles = g_flAngles;
	TeleportEntity(client, NULL_VECTOR, g_flAngles, NULL_VECTOR);
	int held = g_sGive[0] && g_iItem != 163 ? GetPlayerWeaponSlot(client, g_iSlot) : -1;
	if (held != -1 && GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") != held) weapon = held;
	else if (!g_flRelease || GetGameTime() < g_flRelease) buttons = g_iButtons;
	return Plugin_Changed;
}
