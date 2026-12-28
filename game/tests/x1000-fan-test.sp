// The Shortstop's health and the Force-A-Nature's knockback on a real TF2 server, for game/tests/x1000-fan.sh
// (titantf/titan#2080). Never on a live server. Two Scouts (bots): RED changes weapons and shoots, BLU is the target.
//
//   fan_health                 RED's health after each way to go from the Shortstop to the Force-A-Nature
//   fan_shots list             one shot at each distance with the numbers of the list
//   fan_shots <look> <z> ...   the same for other numbers, in pairs
#include <sourcemod>
#include <sdktools>
#include <tf2_stocks>
#include <tf2attributes>
#include <titan/x1000>
#pragma semicolon 1
#pragma newdecls required

#define SHORTSTOP 220
#define FORCE_A_NATURE 45
#define WINGER 449
#define SHORTSTOP_HEALTH 250125
#define LOOK "apply look velocity on damage"
#define UP "apply z velocity on damage"
#define KEEP -1.0        // the numbers of the list
#define TARGET_HEALTH 5000000
#define TRACK_SECONDS 10.0
#define SELF_AT -1       // the shot of a jump: RED in the air, looking down, nobody hit
#define SELF_UP 300.0    // how high RED is for it

#define At(%1,%2) CreateTimer(%1, %2, _, TIMER_FLAG_NO_MAPCHANGE)

enum Step { Step_None, Step_Settle, Step_Fire, Step_Fly }

int g_iOwn[MAXPLAYERS + 1]; // the primary weapon in the player's TF2 loadout, 0 = TF2's own choice
Step g_step;
float g_flUntil;
ArrayList g_shots; // look, z, distance
int g_iShot;
float g_vRed[3], g_vBlu[3], g_vEyes[3], g_flYaw;
int g_iDamage, g_iHits, g_iFrames;
float g_flHurt, g_flSpeed, g_flUp, g_flHigh, g_vStart[3], g_vBefore[3];
bool g_bLane;

public Plugin myinfo = { name = "x1000 Force-A-Nature test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	g_shots = new ArrayList(3);
	HookEvent("player_hurt", Event_Hurt);
	HookEvent("post_inventory_application", Event_Inventory, EventHookMode_Pre);
	RegServerCmd("fan_health", Command_Health);
	RegServerCmd("fan_shots", Command_Shots);
}

public void OnConfigsExecuted()
{
	g_step = Step_None;
	g_bLane = false;
	LogMessage("FAN ready");
}

int Scout(int team)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) == team && TF2_GetPlayerClass(client) == TFClass_Scout) return client;
	}
	return 0;
}

// ---- weapons

/** What the player has in the TF2 loadout. A bot has stock weapons only, so its own one goes in just before tf2x1000 looks. */
public Action Event_Inventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client && g_iOwn[client] && IsPlayerAlive(client))
	{
		Give(client, 0, g_iOwn[client] == SHORTSTOP ? "tf_weapon_handgun_scout_primary" : "tf_weapon_scattergun", g_iOwn[client], false);
	}
	return Plugin_Continue;
}

/** As titan-tf2loadout puts a weapon of the Titan loadout in a slot (Weapons_Put). */
void Give(int client, int slot, const char[] classname, int item, bool titan = true)
{
	int weapon = CreateEntityByName(classname);
	SetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex", item);
	SetEntProp(weapon, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(weapon, Prop_Send, "m_iEntityLevel", 1);
	SetEntProp(weapon, Prop_Send, "m_bInitialized", 1);
	SetEntProp(weapon, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(weapon);
	TF2_RemoveWeaponSlot(client, slot);
	EquipPlayerWeapon(client, weapon);
	if (titan) TitanX1000_Boost(client, weapon);
}

int Item(int client, int slot)
{
	int weapon = GetPlayerWeaponSlot(client, slot);
	return weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
}

// ---- health

void Note(float seconds, const char[] what)
{
	DataPack pack;
	CreateDataTimer(seconds, Timer_Note, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteString(what);
}

public Action Timer_Note(Handle timer, DataPack pack)
{
	char what[64];
	pack.Reset();
	pack.ReadString(what, sizeof(what));
	int red = Scout(2);
	LogMessage("FAN health %s: weapon=%d second=%d health=%d max=%d", what, Item(red, 0), Item(red, 1), GetClientHealth(red),
		GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, red));
	return Plugin_Stop;
}

void Spawn(int item)
{
	int red = Scout(2);
	g_iOwn[red] = item;
	TF2_RespawnPlayer(red);
}

public Action Timer_Shortstop(Handle timer)
{
	Spawn(SHORTSTOP);
	// TF2 fills the health up before tf2x1000's stats count, so a player with a new Shortstop has 125 of 250,125. At the
	// next locker TF2 keeps the weapon with its stats and sets both of these to 250,125. A bot's weapon is new each time.
	int red = Scout(2);
	SetEntProp(red, Prop_Data, "m_iMaxHealth", SHORTSTOP_HEALTH);
	SetEntityHealth(red, SHORTSTOP_HEALTH);
	return Plugin_Stop;
}

/** titan-tf2loadout gives its weapons 0.17 seconds after the spawn; tf2x1000 fills the health up after 0.1. */
public Action Timer_ShortstopLoadout(Handle timer)
{
	Timer_Shortstop(timer);
	At(0.17, Timer_GiveNature);
	return Plugin_Stop;
}
public Action Timer_Nature(Handle timer) { Spawn(FORCE_A_NATURE); return Plugin_Stop; }
public Action Timer_GiveNature(Handle timer) { Give(Scout(2), 0, "tf_weapon_scattergun", FORCE_A_NATURE); return Plugin_Stop; }
public Action Timer_GiveWinger(Handle timer) { Give(Scout(2), 1, "tf_weapon_handgun_scout_secondary", WINGER); return Plugin_Stop; }
public Action Timer_Hurt(Handle timer) { SetEntityHealth(Scout(2), 60); return Plugin_Stop; }

public Action Timer_Locker(Handle timer)
{
	int red = Scout(2);
	g_iOwn[red] = FORCE_A_NATURE;
	TF2_RegeneratePlayer(red);
	return Plugin_Stop;
}

/** A Force-A-Nature on the ground, and the key that takes it. */
public Action Timer_Pickup(Handle timer)
{
	int red = Scout(2);
	float at[3], look[3] = { 60.0, 0.0, 0.0 };
	GetClientAbsOrigin(red, at);
	at[0] += 35.0;
	at[2] += 10.0;
	int drop = CreateEntityByName("tf_dropped_weapon");
	SetEntProp(drop, Prop_Send, "m_iItemDefinitionIndex", FORCE_A_NATURE);
	SetEntProp(drop, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(drop, Prop_Send, "m_iEntityLevel", 1);
	SetEntProp(drop, Prop_Send, "m_bInitialized", 1);
	SetEntityModel(drop, "models/weapons/c_models/c_double_barrel.mdl");
	TeleportEntity(drop, at, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(drop);
	TeleportEntity(red, NULL_VECTOR, look, { 0.0, 0.0, 0.0 });
	g_vEyes = look;
	KeyValues kv = new KeyValues("+use_action_slot_item_server");
	FakeClientCommandKeyValues(red, kv);
	delete kv;
	kv = new KeyValues("-use_action_slot_item_server");
	FakeClientCommandKeyValues(red, kv);
	delete kv;
	return Plugin_Stop;
}

public Action Timer_Done(Handle timer) { LogMessage("FAN health done"); return Plugin_Stop; }

public Action Command_Health(int args)
{
	PrecacheModel("models/weapons/c_models/c_double_barrel.mdl");
	float t = 0.1;
	At(t, Timer_Shortstop);                             Note(t + 1.0, "shortstop");
	t += 3.0;
	At(t, Timer_ShortstopLoadout); Note(t + 1.0, "loadout-at-spawn"); Note(t + 6.0, "loadout-6-seconds-later");
	t += 8.0;
	At(t, Timer_Shortstop); At(t + 1.0, Timer_GiveNature); Note(t + 2.0, "loadout-in-a-life");
	t += 3.0;
	At(t, Timer_Shortstop); At(t + 1.0, Timer_Pickup);  Note(t + 2.0, "picked-up");
	t += 3.0;
	At(t, Timer_Shortstop); At(t + 1.0, Timer_Locker);  Note(t + 2.0, "locker");
	t += 3.0;
	At(t, Timer_Shortstop); At(t + 1.0, Timer_Nature);  Note(t + 2.0, "respawn");
	t += 3.0;
	At(t, Timer_Shortstop); At(t + 1.0, Timer_GiveWinger); Note(t + 2.0, "shortstop-other-slot");
	t += 3.0;
	At(t, Timer_Shortstop); At(t + 1.0, Timer_Hurt); At(t + 1.1, Timer_GiveNature); Note(t + 2.0, "hurt");
	At(t + 3.0, Timer_Done);
	return Plugin_Handled;
}

// ---- shots

public bool World(int entity, int mask) { return entity == 0 || entity > MaxClients; }

bool Floor(const float at[3], float out[3])
{
	float from[3], to[3];
	from = at;
	from[2] += 100.0;
	to = at;
	to[2] -= 100.0;
	TR_TraceHullFilter(from, to, { -24.0, -24.0, 0.0 }, { 24.0, 24.0, 82.0 }, MASK_PLAYERSOLID, World);
	if (!TR_DidHit() || TR_StartSolid()) return false;
	TR_GetEndPosition(out);
	return true;
}

/** Whether nothing is between this floor and the shot of a jump: RED would stand on it, and only a shot in the air pushes. Looks down, as a trace from below does not see all of it. */
bool Headroom(const float floor[3])
{
	float from[3], to[3];
	from = floor;
	from[2] += SELF_UP;
	to = floor;
	to[2] += 1.0;
	TR_TraceHullFilter(from, to, { -24.0, -24.0, 0.0 }, { 24.0, 24.0, 82.0 }, MASK_PLAYERSOLID, World);
	return !TR_DidHit();
}

/** An open lane of 1,000 units on even ground. */
bool Lane()
{
	int point = FindEntityByClassname(-1, "team_control_point");
	float middle[3], at[3], there[3], floor[3], eye[3], sky[3];
	GetEntPropVector(point, Prop_Send, "m_vecOrigin", middle);
	for (int i = 0; i < 60000; i++)
	{
		at[0] = middle[0] + GetRandomFloat(-2500.0, 2500.0);
		at[1] = middle[1] + GetRandomFloat(-2500.0, 2500.0);
		at[2] = middle[2] + GetRandomFloat(-300.0, 300.0);
		if (!Floor(at, g_vRed) || !Headroom(g_vRed)) continue;
		g_flYaw = GetRandomFloat(-180.0, 180.0);
		bool good = true;
		eye = g_vRed;
		eye[2] += 65.0;
		for (float far = 100.0; far <= 1000.0 && good; far += 100.0)
		{
			there = g_vRed;
			there[0] += Cosine(DegToRad(g_flYaw)) * far;
			there[1] += Sine(DegToRad(g_flYaw)) * far;
			good = Floor(there, floor) && FloatAbs(floor[2] - g_vRed[2]) < 20.0;
			if (!good) break;
			floor[2] += 45.0;
			TR_TraceRayFilter(eye, floor, MASK_SHOT, RayType_EndPoint, World);
			good = !TR_DidHit();
			sky = floor;
			sky[2] += 700.0;
			TR_TraceRayFilter(floor, sky, MASK_PLAYERSOLID, RayType_EndPoint, World);
			good = good && !TR_DidHit();
		}
		if (good)
		{
			LogMessage("FAN lane after %d tries at %.0f %.0f %.0f, yaw %.0f", i, g_vRed[0], g_vRed[1], g_vRed[2], g_flYaw);
			return true;
		}
	}
	return false;
}

public Action Command_Shots(int args)
{
	if (!g_bLane && !(g_bLane = Lane()))
	{
		LogMessage("FAN no lane");
		return Plugin_Handled;
	}
	int far[] = { 100, 300, 600, 1000, SELF_AT };
	g_shots.Clear();
	for (int arg = 1; arg <= args; arg += 2)
	{
		char text[16];
		GetCmdArg(arg, text, sizeof(text));
		any shot[3];
		shot[0] = StrEqual(text, "list") ? KEEP : StringToFloat(text);
		GetCmdArg(arg + 1, text, sizeof(text));
		shot[1] = shot[0] == KEEP ? KEEP : StringToFloat(text);
		for (int i = 0; i < sizeof(far); i++)
		{
			shot[2] = far[i];
			g_shots.PushArray(shot);
		}
	}
	g_iOwn[Scout(2)] = FORCE_A_NATURE;
	TF2_RespawnPlayer(Scout(2));
	g_iShot = -1;
	CreateTimer(1.5, Timer_NextShot, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Timer_NextShot(Handle timer) { NextShot(); return Plugin_Stop; }

void NextShot()
{
	if (++g_iShot >= g_shots.Length)
	{
		g_step = Step_None;
		LogMessage("FAN shots done");
		return;
	}
	int red = Scout(2), blu = Scout(3);
	int far = g_shots.Get(g_iShot, 2);
	TF2_RespawnPlayer(blu);
	float red2[3];
	red2 = g_vRed;
	g_vEyes[2] = 0.0;
	g_vEyes[1] = g_flYaw;
	g_vBlu = g_vRed;
	float apart = far == SELF_AT ? 1000.0 : float(far);
	g_vBlu[0] += Cosine(DegToRad(g_flYaw)) * apart;
	g_vBlu[1] += Sine(DegToRad(g_flYaw)) * apart;
	Floor(g_vBlu, g_vBlu);
	g_vBlu[2] += 1.0;
	red2[2] += far == SELF_AT ? SELF_UP : 1.0;
	g_vEyes[0] = far == SELF_AT ? 89.0 : RadToDeg(ArcTangent2(red2[2] + 65.0 - g_vBlu[2] - 41.0, apart));
	TeleportEntity(red, red2, g_vEyes, { 0.0, 0.0, 0.0 });
	TeleportEntity(blu, g_vBlu, NULL_VECTOR, { 0.0, 0.0, 0.0 });
	int weapon = GetPlayerWeaponSlot(red, 0);
	SetEntPropEnt(red, Prop_Send, "m_hActiveWeapon", weapon);
	if (view_as<float>(g_shots.Get(g_iShot, 0)) != KEEP)
	{
		TF2Attrib_SetByName(weapon, LOOK, view_as<float>(g_shots.Get(g_iShot, 0)));
		TF2Attrib_SetByName(weapon, UP, view_as<float>(g_shots.Get(g_iShot, 1)));
		TF2Attrib_ClearCache(weapon);
	}
	SetEntProp(weapon, Prop_Send, "m_iClip1", 2);
	SetEntPropFloat(weapon, Prop_Send, "m_flNextPrimaryAttack", GetGameTime());
	g_iDamage = g_iHits = g_iFrames = 0;
	g_flHurt = g_flSpeed = g_flUp = g_flHigh = 0.0;
	g_step = Step_Settle;
	g_flUntil = GetGameTime() + (far == SELF_AT ? 0.1 : 0.6);
}

void Say(const char[] problem, float air)
{
	int far = g_shots.Get(g_iShot, 2);
	int weapon = GetPlayerWeaponSlot(Scout(2), 0);
	float at[3];
	GetClientAbsOrigin(Scout(3), at);
	at[2] = g_vStart[2];
	LogMessage("FAN shot look=%.0f z=%.0f at=%d damage=%d hits=%d speed=%.0f up=%.0f high=%.0f far=%.0f air=%.1f%s", Stat(weapon, LOOK),
		Stat(weapon, UP), far, g_iDamage, g_iHits, g_flSpeed, g_flUp, g_flHigh, far == SELF_AT ? 0.0 : GetVectorDistance(at, g_vStart), air, problem);
	NextShot();
}

float Stat(int weapon, char[] name)
{
	Address stat = TF2Attrib_GetByName(weapon, name);
	return stat == Address_Null ? 0.0 : TF2Attrib_GetValue(stat);
}

public void OnGameFrame()
{
	if (g_step == Step_None) return;
	float now = GetGameTime(), speed[3], at[3];
	int red = Scout(2), blu = Scout(3);
	bool self = g_shots.Get(g_iShot, 2) == SELF_AT;
	if (g_step == Step_Settle && now >= g_flUntil)
	{
		g_step = Step_Fire;
		g_flUntil = now + 2.0;
		GetEntPropVector(red, Prop_Data, "m_vecAbsVelocity", g_vBefore);
		GetClientAbsOrigin(blu, g_vStart);
		SetEntityHealth(blu, TARGET_HEALTH); // now, as tf2x1000 sets it 0.1 seconds after the spawn
	}
	else if (g_step == Step_Fire && self)
	{
		// The shooter's own push: the jump of its speed in one frame, less what falling takes.
		GetEntPropVector(red, Prop_Data, "m_vecAbsVelocity", speed);
		if (speed[2] - g_vBefore[2] > 50.0 || now >= g_flUntil)
		{
			g_flSpeed = SquareRoot(speed[0] * speed[0] + speed[1] * speed[1]);
			g_flUp = speed[2] - g_vBefore[2];
			Say(now >= g_flUntil ? " NO PUSH" : "", 0.0);
			return;
		}
		g_vBefore = speed;
	}
	else if (g_step == Step_Fire)
	{
		if (g_iHits)
		{
			g_step = Step_Fly;
			g_flHurt = now;
			g_flUntil = now + TRACK_SECONDS;
		}
		else if (now >= g_flUntil) { Say(" NO HIT", 0.0); return; }
	}
	if (g_step == Step_Fly)
	{
		GetEntPropVector(blu, Prop_Data, "m_vecAbsVelocity", speed);
		GetClientAbsOrigin(blu, at);
		float flat = SquareRoot(speed[0] * speed[0] + speed[1] * speed[1]);
		if (flat > g_flSpeed) g_flSpeed = flat;
		if (speed[2] > g_flUp) g_flUp = speed[2];
		if (at[2] - g_vStart[2] > g_flHigh) g_flHigh = at[2] - g_vStart[2];
		bool down = ++g_iFrames > 5 && GetEntityFlags(blu) & FL_ONGROUND;
		if (down || now >= g_flUntil || !IsPlayerAlive(blu)) Say(!IsPlayerAlive(blu) ? " DIED" : down ? "" : " STILL FLYING", now - g_flHurt);
	}
}

public void Event_Hurt(Event event, const char[] name, bool dontBroadcast)
{
	if (g_step != Step_Fire && g_step != Step_Fly || GetClientOfUserId(event.GetInt("attacker")) != Scout(2)) return;
	g_iHits++;
	g_iDamage += event.GetInt("damageamount");
}

/** The bots do nothing but what the test wants. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!IsFakeClient(client)) return Plugin_Continue;
	buttons = 0;
	impulse = 0;
	weapon = 0;
	vel[0] = vel[1] = vel[2] = 0.0;
	if (client == Scout(2))
	{
		angles = g_vEyes;
		TeleportEntity(client, NULL_VECTOR, g_vEyes, NULL_VECTOR);
		if (g_step == Step_Fire && !g_iHits) buttons = IN_ATTACK;
	}
	return Plugin_Changed;
}
