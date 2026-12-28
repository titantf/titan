// The rules of the robot heads (titan-mvm/heads-pure.sp, #883).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"

#include "../titan-mvm/heads-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm robot heads",
	author = "Titan",
	description = "Plugin test: which head a robot leaves, how often, its look and reach",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-heads");
	Tests_Run("Size", Test_Size);
	Tests_Run("Chance", Test_Chance);
	Tests_Run("Model", Test_Model);
	Tests_Run("Reach", Test_Reach);
	Tests_Run("Fade", Test_Fade);
	Tests_Run("New mission", Test_NewMission);
	Tests_End();
}

void Test_Size()
{
	AssertEq("a robot", Heads_Size(false, false, false), HEADS_ROBOT);
	AssertEq("a giant", Heads_Size(false, false, true), HEADS_GIANT);
	AssertEq("a giant boss is a boss", Heads_Size(false, true, true), HEADS_BOSS);
	AssertEq("a Buster is a Buster", Heads_Size(true, true, true), HEADS_BUSTER);
	char id[16];
	Heads_SizeId(HEADS_ROBOT, id, sizeof(id));
	AssertStrEq("robot id", id, "robot");
	Heads_SizeId(HEADS_GIANT, id, sizeof(id));
	AssertStrEq("giant id", id, "giant");
	Heads_SizeId(HEADS_BOSS, id, sizeof(id));
	AssertStrEq("boss id", id, "boss");
	Heads_SizeId(HEADS_BUSTER, id, sizeof(id));
	AssertStrEq("buster id", id, "buster");
}

void Test_Chance()
{
	AssertEq("6% of robots", Heads_Chance(HEADS_ROBOT, 0, 100), 60);
	AssertEq("40% of giants", Heads_Chance(HEADS_GIANT, 0, 100), 400);
	AssertEq("every boss", Heads_Chance(HEADS_BOSS, 0, 100), 1000);
	AssertEq("a quarter of the Busters", Heads_Chance(HEADS_BUSTER, 0, 100), 250);
	AssertEq("tier 1 rolls again at 20%", Heads_Chance(HEADS_ROBOT, 1, 100), 248);
	AssertEq("tier 3 always drops", Heads_Chance(HEADS_ROBOT, 3, 100), 1000);
	AssertEq("an unknown tier adds nothing", Heads_Chance(HEADS_ROBOT, 7, 100), 60);
	AssertEq("half as often", Heads_Chance(HEADS_ROBOT, 0, 50), 30);
	AssertEq("never above always", Heads_Chance(HEADS_BOSS, 0, 1000), 1000);
	AssertEq("0 is never", Heads_Chance(HEADS_BOSS, 0, 0), 0);
	AssertEq("no such size", Heads_Chance(9, 0, 100), 0);
}

void Test_Model()
{
	char model[PLATFORM_MAX_PATH];
	AssertTrue("a robot head is drawn as it is", Heads_Model(3, HEADS_ROBOT, model, sizeof(model)) == 1.0);
	AssertStrEq("Soldier", model, "models/bots/gibs/soldierbot_gib_head.mdl");
	AssertTrue("a giant head gib is big already", Heads_Model(6, HEADS_GIANT, model, sizeof(model)) == 1.0);
	AssertStrEq("giant Heavy", model, "models/bots/gibs/heavybot_gib_boss_head.mdl");
	AssertTrue("no giant Medic gib: the robot's, bigger", Heads_Model(5, HEADS_BOSS, model, sizeof(model)) == HEADS_GIANT_SCALE);
	AssertStrEq("boss Medic", model, "models/bots/gibs/medicbot_gib_head.mdl");
	Heads_Model(9, HEADS_ROBOT, model, sizeof(model));
	AssertStrEq("Engineer", model, "models/bots/bot_worker/bot_worker_head_gib.mdl");
	AssertTrue("a small Buster", Heads_Model(4, HEADS_BUSTER, model, sizeof(model)) == HEADS_BUSTER_SCALE);
	AssertStrEq("Buster", model, "models/bots/demo/bot_sentry_buster.mdl");
	Heads_Model(0, HEADS_ROBOT, model, sizeof(model));
	AssertStrEq("no class is a Soldier", model, "models/bots/gibs/soldierbot_gib_head.mdl");
	AssertEq("BLU skin", Heads_Skin(HEADS_GIANT), 1);
	AssertEq("the Buster has one skin", Heads_Skin(HEADS_BUSTER), 0);
}

void Test_Reach()
{
	float feet[3] = { 100.0, 100.0, 0.0 };
	float head[3] = { 130.0, 130.0, 4.0 };
	AssertTrue("next to it", Heads_InReach(feet, head));
	head[0] = 150.0;
	AssertFalse("a step away", Heads_InReach(feet, head));
	head[0] = 100.0;
	head[1] = 100.0;
	head[2] = 96.0;
	AssertTrue("over their head", Heads_InReach(feet, head));
	head[2] = 120.0;
	AssertFalse("on the floor above", Heads_InReach(feet, head));
	head[2] = -30.0;
	AssertFalse("on the floor below", Heads_InReach(feet, head));
}

void Test_Fade()
{
	AssertEq("solid", Heads_Alpha(60.0), 255);
	AssertEq("half gone", Heads_Alpha(2.0), 127);
	AssertEq("gone", Heads_Alpha(0.0), 0);
	AssertEq("never below 0", Heads_Alpha(-1.0), 0);
}

void Test_NewMission()
{
	char last[64];
	AssertTrue("the first mission of the map", Heads_NewMission(last, sizeof(last), "mvm_decoy_advanced"));
	AssertFalse("its next wave, or a start over", Heads_NewMission(last, sizeof(last), "mvm_decoy_advanced"));
	AssertFalse("no mission name", Heads_NewMission(last, sizeof(last), ""));
	AssertTrue("another mission on the same map", Heads_NewMission(last, sizeof(last), "mvm_decoy_expert1"));
	AssertStrEq("remembered", last, "mvm_decoy_expert1");
	last[0] = '\0'; // it was won
	AssertTrue("the same mission again after its win", Heads_NewMission(last, sizeof(last), "mvm_decoy_expert1"));
}
