// qswf: dropped weapons, Halloween pickups and the oddities that end a game float and turn, as in Quake.
// After "Quake Style Weapon Floating" 1.0 by ZyLx, with the same settings and the same look. The old build
// looked at every entity of the map in every frame, 0.68 ms on the x1000 server; this one keeps a list of the
// things that can float (titantf/titan#3969).
//
// The x1000 server's map-cfg/unload_gamemodes.cfg loads it from plugins/disabled on normal maps, so it starts late:
// OnMapStart takes in what lies there already. Needs the VPhysics extension (setup-addons.sh, for trailgun).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <titan/version>

#define LIFT      30.0   // units up when a weapon comes to rest
#define BOB_SPEED 5.0
#define BOB_SIZE  20.0
#define CHECK     8      // the physics engine is asked in every 8th frame whether a thing still lies still
#define FULL_MOVE 16     // a real teleport in every 16th frame, see Move; a multiple of 4
#define END_GAME  "EndGame_"   // in the name of an oddity that ends the game (titan-supply/oddity.sp)

// From the VPhysics extension's own include (asherkin), only what is used here.
native bool Phys_IsPhysicsObject(int entity);
native bool Phys_IsAsleep(int entity);
native void Phys_EnableMotion(int entity, bool enable);
forward void Phys_OnObjectSleep(int entity);

public Extension __ext_vphysics =
{
	name = "VPhysics",
	file = "vphysics.ext",
	autoload = 1,
	required = 1,
};

ConVar g_cvEnabled;
ConVar g_cvMotion;
ConVar g_cvSpeed;
ArrayList g_hThings;   // what floats once it lies still: its reference, and whether it lay still at the last look
int g_iOrigin;         // where every entity keeps these three; by name each read and write is a search
int g_iAngles;
int g_iFrame;

public Plugin myinfo =
{
	name = "Quake Style Weapon Floating",
	author = "ZyLx, titan.tf",
	description = "Dropped weapons float and turn, as in Quake",
	version = TITAN_VERSION,
	url = "https://github.com/titantf/titan"
};

public void OnPluginStart()
{
	g_cvEnabled = CreateConVar("sm_qswf_enabled", "1", "Dropped weapons float and turn", _, true, 0.0, true, 1.0);
	g_cvMotion = CreateConVar("sm_qswf_motion", "1", "1 = a floating weapon can still be pushed, 0 = it stays where it is", _, true, 0.0, true, 1.0);
	g_cvSpeed = CreateConVar("sm_qswf_speed", "5.0", "How fast they turn");
	g_hThings = new ArrayList(2);
	g_iOrigin = FindSendPropInfo("CBaseEntity", "m_vecOrigin");
	g_iAngles = FindSendPropInfo("CBaseEntity", "m_angRotation");
	g_iFrame = FindSendPropInfo("CBaseEntity", "m_ubInterpolationFrame");
	if (g_iOrigin <= 0 || g_iAngles <= 0 || g_iFrame <= 0)
	{
		SetFailState("The place, angles or frame number of an entity was not found");
	}
}

public void OnMapStart()
{
	g_hThings.Clear();
	char classname[32];
	for (int entity = MaxClients + 1; entity < GetMaxEntities(); entity++)
	{
		if (IsValidEntity(entity) && GetEntityClassname(entity, classname, sizeof(classname)))
		{
			OnEntityCreated(entity, classname);
		}
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (entity <= MaxClients)
	{
		return;
	}
	if (IsDrop(classname))
	{
		Keep(EntIndexToEntRef(entity));
	}
	else if (strncmp(classname, "prop_physics", 12) == 0)
	{
		RequestFrame(Frame_Prop, EntIndexToEntRef(entity));   // it gets its name after this
	}
}

/** tf_dropped_weapon and tf_halloween_pickup. */
bool IsDrop(const char[] classname)
{
	return strncmp(classname, "tf_drop", 7) == 0 || strncmp(classname, "tf_hall", 7) == 0;
}

void Frame_Prop(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity == INVALID_ENT_REFERENCE)
	{
		return;
	}
	char name[128];
	GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
	if (StrContains(name, END_GAME) != -1)
	{
		Keep(ref);
	}
}

void Keep(int ref)
{
	if (g_hThings.FindValue(ref) == -1)
	{
		g_hThings.Set(g_hThings.Push(ref), false, 1);
	}
}

public void Phys_OnObjectSleep(int entity)
{
	char classname[32];
	if (g_cvEnabled.BoolValue && GetEntityClassname(entity, classname, sizeof(classname)) && strncmp(classname, "tf_drop", 7) == 0)
	{
		Phys_EnableMotion(entity, g_cvMotion.BoolValue);
		RequestFrame(Frame_Lift, EntIndexToEntRef(entity));
	}
}

void Frame_Lift(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity != INVALID_ENT_REFERENCE && LiesStill(entity))
	{
		float origin[3];
		GetEntPropVector(entity, Prop_Send, "m_vecOrigin", origin);
		origin[2] += LIFT;
		TeleportEntity(entity, origin, NULL_VECTOR, NULL_VECTOR);
		int i = g_hThings.FindValue(ref);
		if (i != -1)
		{
			g_hThings.Set(i, true, 1);   // floats from the next frame on, not from the next look
		}
	}
}

bool LiesStill(int entity)
{
	return Phys_IsPhysicsObject(entity) && Phys_IsAsleep(entity);
}

public void OnGameFrame()
{
	if (g_hThings.Length == 0 || !g_cvEnabled.BoolValue)
	{
		return;
	}
	float now = GetGameTime();
	float angles[3], origin[3];
	float turn = now * g_cvSpeed.FloatValue * 5.0;
	angles[1] = turn - 360.0 * RoundToFloor(turn / 360.0);
	float bob = Cosine(BOB_SPEED * now) * BOB_SIZE * GetTickInterval();
	int tick = GetGameTickCount();
	for (int i = g_hThings.Length - 1; i >= 0; i--)
	{
		int entity = EntRefToEntIndex(g_hThings.Get(i));
		if (entity == INVALID_ENT_REFERENCE)
		{
			g_hThings.Erase(i);
			continue;
		}
		if ((tick + entity) % CHECK == 0)
		{
			g_hThings.Set(i, LiesStill(entity), 1);
		}
		if (g_hThings.Get(i, 1))
		{
			GetEntDataVector(entity, g_iOrigin, origin);
			origin[2] += bob;
			Move(entity, tick + entity, origin, angles);
		}
	}
}

/**
 * One step of a floating thing. A teleport also moves the body in the physics engine, which nobody sees: a few
 * things at a time get one, the others only the three values that a teleport sends to the players. The body is
 * never more than 4.8 units and 6 degrees behind.
 */
void Move(int entity, int turn, const float origin[3], const float angles[3])
{
	if (turn % FULL_MOVE == 0)
	{
		TeleportEntity(entity, origin, angles, NULL_VECTOR);
		return;
	}
	SetEntDataVector(entity, g_iOrigin, origin, true);
	SetEntDataVector(entity, g_iAngles, angles, true);
	// Another number than in the frame before = no smoothing on the player's side, as after a teleport.
	SetEntData(entity, g_iFrame, turn % 4, 1, true);
}
