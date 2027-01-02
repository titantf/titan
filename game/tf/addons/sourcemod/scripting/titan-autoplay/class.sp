// titan-autoplay: the basics of each class. Which weapon to hold, when to
// press fire, and the jobs of Medic, Engineer and Spy.

#include "weapons.sp"

#define METAL_SENTRY 130
#define METAL_DISPENSER 100
#define ENGINEER_NEST 900.0   // builds this near the objective

enum struct ClassWork
{
	int build;         // -1 none, 0 dispenser, 2 sentry: a blueprint is in hand
	float buildAt;     // game time it was taken out
	float buildNext;   // no new try before this
	float buildYaw;    // where to look while placing
	float disguiseAt;
	float boltAt;      // when a Huntsman draw or a sniper scope started
	float tapAt;       // next press of a button that must be let go in between
	int workOn;        // reference of the building to hit with the wrench
}

ClassWork g_Work[MAXPLAYERS + 1];

void Class_Reset(int client)
{
	g_Work[client].build = -1;
	g_Work[client].buildAt = 0.0;
	g_Work[client].buildNext = GetGameTime() + 2.0;
	g_Work[client].buildYaw = 0.0;
	g_Work[client].disguiseAt = GetGameTime() + 1.0;
	g_Work[client].boltAt = 0.0;
	g_Work[client].tapAt = 0.0;
	g_Work[client].workOn = INVALID_ENT_REFERENCE;
}

bool Class_NeedsAmmo(int client)
{
	TFClassType class = TF2_GetPlayerClass(client);
	if (class == TFClass_Engineer)
	{
		return Class_Metal(client) < 100;
	}
	if (class == TFClass_Medic || class == TFClass_Spy)
	{
		return false;
	}
	int weapon = GetPlayerWeaponSlot(client, 0);
	return weapon > MaxClients && Class_Rounds(client, weapon) == 0;
}

/** This player's building of a kind, -1 without one. */
static int Class_Building(int client, const char[] classname)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, classname)) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hBuilder") == client && GetEntProp(entity, Prop_Send, "m_bPlacing") == 0)
		{
			return entity;
		}
	}
	return -1;
}

static bool Class_NeedsWrench(int building)
{
	return GetEntProp(building, Prop_Send, "m_bHasSapper") != 0
		|| GetEntProp(building, Prop_Send, "m_iHealth") < GetEntProp(building, Prop_Send, "m_iMaxHealth")
		|| GetEntProp(building, Prop_Send, "m_iUpgradeLevel") < 3 && GetEntProp(building, Prop_Send, "m_bMiniBuilding") == 0
		|| GetEntProp(building, Prop_Send, "m_bBuilding") != 0;
}

/** A goal that comes from the class itself, before the objective. */
bool Class_Goal(int client, const float origin[3], bool fighting)
{
	TFClassType class = TF2_GetPlayerClass(client);
	float at[3];
	if (class == TFClass_Medic && GetPlayerWeaponSlot(client, 1) > MaxClients)
	{
		int patient = Sense_Patient(client, origin);
		g_Sight[client].hurtMate = patient > 0 ? GetClientUserId(patient) : 0;
		if (patient > 0 && Goal_Allowed(client, Goal_Class))
		{
			GetClientAbsOrigin(patient, at);
			g_Goal[client].kind = Goal_Class;
			g_Goal[client].pos = at;
			g_Goal[client].radius = 180.0;
			return true;
		}
		return false;
	}
	if (class != TFClass_Engineer)
	{
		return false;
	}
	g_Work[client].workOn = INVALID_ENT_REFERENCE;
	int sentry = Class_Building(client, "obj_sentrygun");
	int dispenser = Class_Building(client, "obj_dispenser");
	int job = -1;
	if (sentry != -1 && Class_NeedsWrench(sentry))
	{
		job = sentry;
	}
	else if (dispenser != -1 && Class_NeedsWrench(dispenser) && !fighting)
	{
		job = dispenser;
	}
	else if (sentry != -1)
	{
		job = sentry; // stay with it
	}
	if (job == -1)
	{
		return false;
	}
	if (Class_NeedsWrench(job))
	{
		g_Work[client].workOn = EntIndexToEntRef(job);
	}
	if (!Goal_Allowed(client, Goal_Class))
	{
		return false; // no way there a moment ago
	}
	GetEntPropVector(job, Prop_Data, "m_vecAbsOrigin", at);
	g_Goal[client].kind = Goal_Class;
	g_Goal[client].pos = at;
	g_Goal[client].radius = 62.0;
	return true;
}

/**
 * Engineer: takes out a blueprint near the objective and places it. True while
 * placing, then `look` is where to aim and `fire` presses the button.
 */
static bool Class_Build(int client, const float origin[3], float look[3], bool &fire)
{
	float now = GetGameTime();
	int build = g_Work[client].build;
	if (build != -1)
	{
		bool done = Class_Building(client, build == 2 ? "obj_sentrygun" : "obj_dispenser") != -1;
		if (done || now - g_Work[client].buildAt > 4.0)
		{
			g_Work[client].build = -1;
			g_Work[client].buildNext = now + (done ? 1.0 : 6.0);
			return false;
		}
		// A quarter turn each second until the ground fits.
		look[0] = 12.0;
		look[1] = g_Work[client].buildYaw + 90.0 * float(RoundToFloor(now - g_Work[client].buildAt));
		look[2] = 0.0;
		fire = now - g_Work[client].buildAt > 0.5 && RoundToFloor(now * 5.0) % 2 == 0;
		return true;
	}
	if (now < g_Work[client].buildNext || now - g_Sight[client].seenAt < 2.0)
	{
		return false;
	}
	g_Work[client].buildNext = now + 1.0;
	int want = -1;
	if (Class_Building(client, "obj_sentrygun") == -1)
	{
		want = Class_Metal(client) >= METAL_SENTRY && GetVectorDistance(origin, g_Goal[client].pos) < ENGINEER_NEST
			&& g_Goal[client].kind != Goal_Ammo && g_Goal[client].kind != Goal_Health ? 2 : -1;
	}
	else if (Class_Building(client, "obj_dispenser") == -1 && Class_Metal(client) >= METAL_DISPENSER)
	{
		want = 0;
	}
	if (want == -1)
	{
		return false;
	}
	float angles[3];
	GetClientEyeAngles(client, angles);
	g_Work[client].build = want;
	g_Work[client].buildAt = now;
	g_Work[client].buildYaw = angles[1];
	FakeClientCommand(client, "build %d 0", want);
	return false;
}

/** Spy: a fresh disguise as the enemy whenever nobody is near. */
static void Class_Disguise(int client)
{
	float now = GetGameTime();
	if (now < g_Work[client].disguiseAt || TF2_IsPlayerInCondition(client, TFCond_Disguised) || g_Sight[client].visible)
	{
		return;
	}
	g_Work[client].disguiseAt = now + 8.0;
	static const TFClassType looks[] = { TFClass_Sniper, TFClass_Soldier, TFClass_Engineer, TFClass_Medic, TFClass_Pyro };
	TF2_DisguisePlayer(client, GetClientTeam(client) == 2 ? TFTeam_Blue : TFTeam_Red, looks[GetURandomInt() % sizeof(looks)]);
}

/** What the class wants from this tick. */
enum struct Act
{
	int weapon;       // to hold, -1 = as it is
	int buttons;
	bool look;        // aim at `at`, or at `angles` when `useAngles`
	bool useAngles;
	float at[3];
	float angles[3];
	float near;       // keep at most this far from the enemy, 0 = the goal decides
	float cone;       // fires when the aim is this close (degrees)
	int fire;         // buttons pressed once the aim is right
}

/** Fills `act` for the class: weapon, aim and buttons. */
void Class_Act(int client, const float origin[3], const float eye[3], Act act)
{
	float now = GetGameTime();
	TFClassType class = TF2_GetPlayerClass(client);
	act.weapon = -1;
	act.cone = 6.0;

	if (class == TFClass_Engineer)
	{
		bool press = false;
		if (Class_Build(client, origin, act.angles, press))
		{
			act.look = true;
			act.useAngles = true;
			act.cone = 180.0;
			act.fire = press ? IN_ATTACK : 0;
			return;
		}
		int job = EntRefToEntIndex(g_Work[client].workOn);
		if (job > MaxClients)
		{
			Sense_Centre(job, act.at);
			if (GetVectorDistance(origin, act.at) < 130.0)
			{
				act.weapon = GetPlayerWeaponSlot(client, 2);
				act.look = true;
				act.cone = 35.0;
				act.fire = IN_ATTACK;
				return;
			}
		}
	}
	else if (class == TFClass_Medic)
	{
		int patient = GetClientOfUserId(g_Sight[client].hurtMate);
		if (patient > 0 && IsClientInGame(patient) && IsPlayerAlive(patient))
		{
			Sense_Centre(patient, act.at);
			float dist = GetVectorDistance(eye, act.at);
			if (dist < 430.0 && GetPlayerWeaponSlot(client, 1) > MaxClients && Sense_CanSee(eye, patient))
			{
				act.weapon = GetPlayerWeaponSlot(client, 1);
				act.look = true;
				act.cone = 12.0;
				act.fire = IN_ATTACK;
				// The beam stays on its old target while fire is held, so let go once.
				int healed = HasEntProp(act.weapon, Prop_Send, "m_hHealingTarget") ? GetEntPropEnt(act.weapon, Prop_Send, "m_hHealingTarget") : -1;
				if (healed > 0 && healed != patient && now >= g_Work[client].tapAt)
				{
					g_Work[client].tapAt = now + 1.0;
					act.fire = 0;
				}
				bool danger = GetClientHealth(client) < 60 || GetClientHealth(patient) < 70;
				if (danger && now - g_Sight[client].seenAt < 2.0)
				{
					act.buttons |= IN_ATTACK2; // the charge; does nothing until it is full
				}
				return;
			}
		}
	}
	else if (class == TFClass_Spy)
	{
		Class_Disguise(client);
	}
	Class_Fight(client, class, eye, act);
}

static void Class_Fight(int client, TFClassType class, const float eye[3], Act act)
{
	float now = GetGameTime();
	int enemy = EntRefToEntIndex(g_Sight[client].enemy);
	if (enemy <= 0 || !Sense_IsTarget(client, enemy))
	{
		Class_Idle(client, class, act);
		return;
	}
	Sense_Centre(enemy, act.at);
	if (!g_Sight[client].visible)
	{
		act.at = g_Sight[client].seenPos; // where it went out of sight, not through the wall
	}
	float dist = GetVectorDistance(eye, act.at);
	act.look = g_Sight[client].visible || now - g_Sight[client].seenAt < 1.0;

	// The weapon: the first one that has rounds and reaches.
	int primary = Class_Usable(client, 0), secondary = Class_Usable(client, 1), melee = GetPlayerWeaponSlot(client, 2);
	int weapon = primary != -1 ? primary : (secondary != -1 ? secondary : melee);
	bool sapping = false;
	if (class == TFClass_Pyro)
	{
		act.near = 220.0;
		if (dist > 550.0 && secondary != -1)
		{
			weapon = secondary;
		}
	}
	else if (class == TFClass_Sniper && dist < 350.0 && secondary != -1)
	{
		weapon = secondary;
	}
	else if (class == TFClass_Scout)
	{
		act.near = 300.0;
	}
	else if (class == TFClass_Medic)
	{
		weapon = primary != -1 ? primary : melee; // the medigun does not shoot
	}
	else if (class == TFClass_Heavy)
	{
		act.near = 600.0;
	}
	else if (class == TFClass_Spy)
	{
		weapon = primary != -1 ? primary : melee;
		float enemyAngles[3], enemyDir[3], to[3];
		if (enemy <= MaxClients)
		{
			GetClientEyeAngles(enemy, enemyAngles);
			enemyAngles[0] = 0.0;
			GetAngleVectors(enemyAngles, enemyDir, NULL_VECTOR, NULL_VECTOR);
			MakeVectorFromPoints(eye, act.at, to);
			to[2] = 0.0;
			NormalizeVector(to, to);
			if (GetVectorDotProduct(enemyDir, to) > 0.3 && dist < 700.0)
			{
				act.near = 20.0; // it looks away: knife
				weapon = melee;
			}
		}
		else if (dist < 300.0 && GetPlayerWeaponSlot(client, 1) > MaxClients && Class_CanSap(enemy))
		{
			act.near = 20.0;
			weapon = GetPlayerWeaponSlot(client, 1); // sapper
			sapping = true;
		}
	}
	if (dist < 75.0 && !sapping && melee > MaxClients && class != TFClass_Pyro && class != TFClass_Heavy)
	{
		weapon = melee;
	}
	if (weapon <= MaxClients)
	{
		Class_Idle(client, class, act);
		return;
	}
	act.weapon = weapon;

	char classname[64];
	GetEntityClassname(weapon, classname, sizeof(classname));
	if (weapon == melee || sapping)
	{
		act.near = 20.0;
		act.cone = 25.0;
		act.fire = dist < 100.0 ? IN_ATTACK : 0;
		return;
	}
	if (!g_Sight[client].visible)
	{
		if (class == TFClass_Heavy)
		{
			act.buttons |= IN_ATTACK2; // keep the barrel turning
		}
		return;
	}

	float speed = Class_ShotSpeed(classname);
	if (speed > 0.0)
	{
		float velocity[3];
		GetEntPropVector(enemy, Prop_Data, "m_vecAbsVelocity", velocity);
		float time = dist / speed;
		if (time > 1.0)
		{
			time = 1.0;
		}
		act.at[0] += velocity[0] * time;
		act.at[1] += velocity[1] * time;
		if (StrContains(classname, "rocket") != -1)
		{
			act.at[2] -= 25.0; // at the feet
		}
		else if (speed <= 1200.0)
		{
			act.at[2] += 400.0 * time * time; // falls on the way
		}
		act.cone = 7.0;
	}
	if (StrContains(classname, "flamethrower") != -1)
	{
		act.cone = 18.0;
		act.fire = dist < 380.0 ? IN_ATTACK : 0;
		return;
	}
	if (StrContains(classname, "sniperrifle_classic") != -1)
	{
		// The Classic charges while fire is held and shoots when it is let go.
		if (now - g_Work[client].boltAt > 2.9)
		{
			g_Work[client].boltAt = now;
		}
		act.buttons |= now - g_Work[client].boltAt < 2.6 ? IN_ATTACK : 0;
		return;
	}
	if (StrContains(classname, "sniperrifle") != -1)
	{
		Class_Snipe(client, enemy, act);
		return;
	}
	if (StrContains(classname, "compound_bow") != -1)
	{
		// Draw for a second, then let go.
		if (now - g_Work[client].boltAt > 1.4)
		{
			g_Work[client].boltAt = now;
		}
		act.buttons |= now - g_Work[client].boltAt < 1.1 ? IN_ATTACK : 0;
		return;
	}
	if (StrContains(classname, "pipebomblauncher") != -1 && RoundToFloor(now) % 3 == 0)
	{
		act.buttons |= IN_ATTACK2; // set the stickies off
	}
	if (GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") == ITEM_BEGGARS)
	{
		act.buttons |= Class_LoadsBeggars(client, weapon) ? IN_ATTACK : 0;
		return;
	}
	act.fire = IN_ATTACK;
	if (class == TFClass_Heavy && dist > 1400.0)
	{
		act.fire = IN_ATTACK2;
	}
}

static void Class_Snipe(int client, int enemy, Act act)
{
	float now = GetGameTime();
	if (enemy <= MaxClients)
	{
		GetClientEyePosition(enemy, act.at);
	}
	act.cone = 2.0;
	if (!TF2_IsPlayerInCondition(client, TFCond_Zoomed))
	{
		if (now >= g_Work[client].tapAt)
		{
			g_Work[client].tapAt = now + 1.0;
			g_Work[client].boltAt = now;
			act.buttons |= IN_ATTACK2;
		}
		return;
	}
	act.fire = now - g_Work[client].boltAt > 1.6 ? IN_ATTACK : 0;
}

/** Nobody to fight: the main weapon in hand, loaded, and the scope off. */
static void Class_Idle(int client, TFClassType class, Act act)
{
	float now = GetGameTime();
	if (TF2_IsPlayerInCondition(client, TFCond_Zoomed) && now >= g_Work[client].tapAt)
	{
		g_Work[client].tapAt = now + 1.0;
		act.buttons |= IN_ATTACK2;
	}
	int weapon = Class_Usable(client, class == TFClass_Medic ? 1 : 0);
	if (class == TFClass_Spy)
	{
		weapon = GetPlayerWeaponSlot(client, 2);
	}
	if (weapon > MaxClients)
	{
		act.weapon = weapon;
	}
	if (RoundToFloor(now) % 4 == 0)
	{
		act.buttons |= IN_RELOAD;
	}
}
