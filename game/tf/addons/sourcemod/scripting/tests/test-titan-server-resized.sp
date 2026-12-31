// Tests of titan-server/resized.sp (#5312): the shape of a resized prop that is built once is no further from the model's own
// shape than the one that is built twice, and it is made faster.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>

#include "harness.sp"
#include "../titan-server/resized.sp"

#define RAYS 3000
#define EDGE 3 // of 3000 rays may land right on an edge: on one of its two faces, or just past it
#define WELD 0.01 // units: how far TF2 lets the second build move a point
#define TURNED 0.001 // a face with another direction than this is another face

// How a resized prop is made. The last one is the model at its own size, with the rays made smaller or larger instead: what
// both of the others should give.
enum
{
	Built_Twice,
	Built_Once,
	Built_Model,
	Built_Count
}

public Plugin myinfo =
{
	name = "Titan tests: titan-server resized props",
	author = "Titan",
	description = "SourceMod tests of titan-server/resized.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

float g_vFrom[RAYS][3];
float g_vTo[RAYS][3];
float g_vHit[Built_Count][RAYS][3];
float g_vNormal[Built_Count][RAYS][3];
bool g_bHit[Built_Count][RAYS];

public void OnPluginStart()
{
	Tests_Begin("titan-server-resized");
	Tests_Run("Resized_FindCall", Test_FindCall);
	Tests_Run("The call is found, changed and put back", Test_Switch);
	Tests_Run("Resized props keep their shape", Test_Shape);
	Tests_End();
}

public void OnPluginEnd()
{
	Resized_OnPluginEnd();
}

void Test_FindCall()
{
	int code[64] = { 0x90, ... };
	AssertEq("other code", Resized_FindCall(code, sizeof(code)), -1);
	static const int real[] = { 0x68, 0x0A, 0xD7, 0x23, 0x3C, 0x89, 0xC3, 0x50, 0x56, 0xE8, 1, 2, 3, 4, 0x83, 0xC4, 0x10, 0x85, 0xC0, 0x74 };
	for (int i = 0; i < sizeof(real); i++)
	{
		code[7 + i] = real[i];
	}
	AssertEq("the call", Resized_FindCall(code, sizeof(code)), 16);
	code[24] = 0xDB;
	AssertEq("another check after it", Resized_FindCall(code, sizeof(code)), -1);
}

void Test_Switch()
{
	Resized_Init();
	AssertTrue("this TF2 has the call", g_pResizedCall != Address_Null);
	AssertEq("it gives nothing", LoadFromAddress(g_pResizedCall, NumberType_Int16) & 0xFFFF, 0xC031);
	Resized_BuildTwice(true);
	AssertEq("it is a call again", LoadFromAddress(g_pResizedCall, NumberType_Int8) & 0xFF, 0xE8);
}

void Test_Shape()
{
	// of the maps with the slowest props: round, long, thin, large and of many parts
	static const char models[][] = {
		"models/weapons/w_models/w_stickybomb2.mdl", "models/weapons/w_models/w_stickybomb_d.mdl",
		"models/player/items/scout/soccer_ball.mdl", "models/weapons/w_models/w_rocket.mdl",
		"models/props_forest/saw_blade.mdl", "models/props_trainyard/drainage_grate01.mdl",
		"models/props_forest/cliff_wall_10.mdl", "models/props_halloween/hwn_jump_hoop01.mdl",
		"models/props_forest/train_engine_01.mdl", "models/props_spytech/satellite_dish001.mdl"
	};
	static const float scales[] = { 0.7, 1.5 };
	float total[Built_Count], further = 0.0;
	int fewest = RAYS, mostOther = 0, moreMissed = 0, moreTurned = 0, missing = 0;
	for (int m = 0; m < sizeof(models); m++)
	{
		PrecacheModel(models[m], true);
		for (int s = 0; s < sizeof(scales); s++)
		{
			float ms[Built_Count], size;
			for (int how = 0; how < Built_Count; how++)
			{
				Resized_BuildTwice(how != Built_Once);
				missing += Shape_Measure(models[m], scales[s], how, size, ms[how]) ? 0 : 1;
				total[how] += ms[how];
			}
			int hits = 0, other = 0;
			for (int i = 0; i < RAYS; i++)
			{
				hits += g_bHit[Built_Model][i] ? 1 : 0;
				other += g_bHit[Built_Twice][i] != g_bHit[Built_Once][i] ? 1 : 0;
			}
			int missed[2], turned[2];
			float off[2], mean[2];
			for (int how = 0; how < 2; how++)
			{
				Shape_Compare(how, missed[how], turned[how], off[how], mean[how]);
			}
			char name[PLATFORM_MAX_PATH];
			strcopy(name, sizeof(name), models[m][FindCharInString(models[m], '/', true) + 1]);
			PrintToServer("shape %s x%.2f (%.0f units): %d of %d hit, %d differ, %.2f ms built twice, %.2f ms once",
				name, scales[s], size, hits, RAYS, other, ms[Built_Twice], ms[Built_Once]);
			PrintToServer("  from the model, twice and once: %d and %d rays differ, %d and %d on another face, at most %.4f and %.4f units off, mean %.5f and %.5f",
				missed[0], missed[1], turned[0], turned[1], off[0], off[1], mean[0], mean[1]);
			fewest = hits < fewest ? hits : fewest;
			mostOther = other > mostOther ? other : mostOther;
			moreMissed = missed[1] - missed[0] > moreMissed ? missed[1] - missed[0] : moreMissed;
			moreTurned = turned[1] - turned[0] > moreTurned ? turned[1] - turned[0] : moreTurned;
			further = off[1] - off[0] > further ? off[1] - off[0] : further;
		}
	}
	PrintToServer("shapes in total: %.1f ms built twice, %.1f ms once", total[Built_Twice], total[Built_Once]);
	// judged after all of them are printed
	AssertEq("every prop was made", missing, 0);
	AssertTrue("enough rays hit each one", fewest > RAYS / 20);
	AssertTrue("the same rays hit it", mostOther <= EDGE);
	AssertTrue("no more rays miss the model's shape", moreMissed <= EDGE);
	AssertTrue("no more rays hit another face", moreTurned <= EDGE);
	AssertTrue("the surface is no further from the model's", further <= WELD);
	AssertTrue("built once is at least three times as fast", total[Built_Once] * 3.0 < total[Built_Twice]);
}

/** How far a resized shape is from the model's own: straight out of the surface, as a ray that skims it makes much of little. */
void Shape_Compare(int how, int &missed, int &turned, float &off, float &mean)
{
	int both = 0;
	for (int i = 0; i < RAYS; i++)
	{
		if (g_bHit[how][i] != g_bHit[Built_Model][i])
		{
			missed++;
		}
		else if (g_bHit[how][i])
		{
			float way[3];
			SubtractVectors(g_vHit[how][i], g_vHit[Built_Model][i], way);
			float far = FloatAbs(GetVectorDotProduct(way, g_vNormal[Built_Model][i]));
			off = far > off ? far : off;
			mean += far;
			both++;
			turned += GetVectorDistance(g_vNormal[how][i], g_vNormal[Built_Model][i]) > TURNED ? 1 : 0;
		}
	}
	mean /= both > 0 ? float(both) : 1.0;
}

/**
 * Makes the resized prop and shoots the rays at it. The first one picks the rays. A physics prop, held still: its shape is
 * made by the same code as a prop_dynamic's, but no ray ever hits a resized prop_dynamic (only stickies, pipes and dropped
 * weapons bounce off it).
 */
bool Shape_Measure(const char[] model, float scale, int how, float &size, float &ms)
{
	int prop = CreateEntityByName("prop_physics_override");
	if (prop == -1)
	{
		return false;
	}
	char value[16];
	FloatToString(scale, value, sizeof(value));
	DispatchKeyValue(prop, "model", model);
	if (how != Built_Model)
	{
		DispatchKeyValue(prop, "modelscale", value);
	}
	DispatchKeyValue(prop, "spawnflags", "8"); // held still
	DispatchKeyValue(prop, "origin", "0 0 4000");
	DispatchSpawn(prop);
	float from = GetEngineTime();
	ActivateEntity(prop);
	ms = (GetEngineTime() - from) * 1000.0;

	float mid[3], mins[3], maxs[3];
	GetEntPropVector(prop, Prop_Send, "m_vecMins", mins);
	GetEntPropVector(prop, Prop_Send, "m_vecMaxs", maxs);
	GetEntPropVector(prop, Prop_Send, "m_vecOrigin", mid);
	if (how == Built_Twice)
	{
		size = GetVectorDistance(mins, maxs);
		for (int i = 0; i < RAYS; i++)
		{
			float out[3];
			for (int a = 0; a < 3; a++)
			{
				g_vTo[i][a] = mid[a] + GetRandomFloat(mins[a], maxs[a]);
				out[a] = GetRandomFloat(-1.0, 1.0);
			}
			NormalizeVector(out, out);
			ScaleVector(out, size * 2.0);
			AddVectors(g_vTo[i], out, g_vFrom[i]);
			SubtractVectors(g_vTo[i], out, g_vTo[i]);
		}
	}
	float grow = how == Built_Model ? scale : 1.0, bottom[3] = { -24.0, -24.0, 0.0 }, top[3] = { 24.0, 24.0, 82.0 };
	ScaleVector(bottom, 1.0 / grow);
	ScaleVector(top, 1.0 / grow);
	for (int i = 0; i < RAYS; i++)
	{
		float start[3], end[3];
		Shape_Resize(g_vFrom[i], mid, 1.0 / grow, start);
		Shape_Resize(g_vTo[i], mid, 1.0 / grow, end);
		if ((i & 1) == 0) // a shot
		{
			TR_ClipRayToEntity(start, end, MASK_ALL, RayType_EndPoint, prop);
		}
		else // a player
		{
			TR_ClipRayHullToEntity(start, end, bottom, top, MASK_ALL, prop);
		}
		g_bHit[how][i] = TR_DidHit();
		TR_GetEndPosition(end);
		Shape_Resize(end, mid, grow, g_vHit[how][i]);
		TR_GetPlaneNormal(null, g_vNormal[how][i]);
	}
	RemoveEntity(prop);
	return true;
}

void Shape_Resize(const float point[3], const float mid[3], float scale, float result[3])
{
	for (int a = 0; a < 3; a++)
	{
		result[a] = mid[a] + (point[a] - mid[a]) * scale;
	}
}
