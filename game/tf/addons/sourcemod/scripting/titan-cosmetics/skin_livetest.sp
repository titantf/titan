// titan-cosmetics: live test of the skin changer (test build only, `#if defined
// TITAN_LIVETEST`; docs/game/LIVE-TESTS.md, titantf/titan#716 and #109).
// scripts/game/live adds one RED bot per class, then runs `sm_titantest_skins`:
//   - the skin tables are consistent: one class per skin, every free skin fits
//     exactly one class, a fitted one (#1591) all nine, every class has skins to
//     pick, and every model animates;
//   - on each class's bot, every skin the menu offers goes on at once through
//     SkinApply_Refresh, the path a menu pick takes: a skin of the class's own
//     skeleton is a wearable merged onto the hidden class model (no custom
//     model), any other is the custom model plus the wearable. The class,
//     health and primary weapon stay the same. A clear takes it all off;
//   - Golden (#1346) and Ice (#1487) on each class's bot are that class's statue
//     models, merged onto the hidden class model like the others, with the hat
//     and the weapon in the hands covered (Golden) or tinted (Ice), and off
//     again with the skin;
//   - on the Spy's bot (#109): while disguised the plain class model shows (no
//     wearable, no custom model, not hidden), also when a skin is picked during
//     the disguise; when it drops the skin is back. Cloaked: no wearable and
//     hidden; uncloaked: back. Ubered: unchanged. On death the ragdoll gets the
//     skin as custom model; after a respawn the skin goes on again.

#define SKINTEST_TICK 0.3
#define SKINTEST_MAX_WAIT 40

int g_iSkinTestSpy;
int g_iSkinTestWait;

void SkinLiveTest_Init()
{
	RegServerCmd("sm_titantest_skins", Command_SkinLiveTest, "Live test: skins go on and off at once, spy states (#716, #109)");
}

public Action Command_SkinLiveTest(int args)
{
	TitanTest_Begin("skins");
	SkinLiveTest_Tables();
	TitanTest_Check(g_hSDKEquipWearable != null, "gamedata: CTFPlayer::EquipWearable found");
	TitanTest_Check(Cosmetics_HasTF2Items(), "TF2Items is loaded, it gives the wearable");

	int bots[10];
	int found = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && IsPlayerAlive(client) && GetClientTeam(client) >= 2)
		{
			int cls = view_as<int>(TF2_GetPlayerClass(client));
			if (cls >= 1 && cls <= 9 && bots[cls] == 0)
			{
				bots[cls] = client;
				found++;
			}
		}
	}
	if (!TitanTest_Equal(found, 9, "one live bot per class") || g_hSDKEquipWearable == null)
	{
		TitanTest_End();
		return Plugin_Handled;
	}
	for (int cls = 1; cls <= 9; cls++)
	{
		SkinLiveTest_Class(bots[cls], cls);
	}
	// Spy states need the disguise to finish, which takes a moment.
	int spy = bots[view_as<int>(TFClass_Spy)];
	SkinLiveTest_Pick(spy, "models/bots/spy/bot_spy.mdl");
	TF2_DisguisePlayer(spy, TFTeam_Blue, TFClass_Scout);
	g_iSkinTestSpy = GetClientUserId(spy);
	g_iSkinTestWait = 0;
	CreateTimer(SKINTEST_TICK, Timer_SkinLiveTestSpy, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

static void SkinLiveTest_Tables()
{
	TitanTest_Equal(sizeof(g_iSkinFreeClass), sizeof(g_sSkinFree), "skin table: one class per free skin");
	TitanTest_Equal(sizeof(g_sSkinFreeNames), sizeof(g_sSkinFree), "skin table: one name per free skin");
	TitanTest_Equal(sizeof(g_iSkinPlusClass), sizeof(g_sSkinPlus), "skin table: one class per Titan+ skin");
	TitanTest_Equal(sizeof(g_sSkinPlusNames), sizeof(g_sSkinPlus), "skin table: one name per Titan+ skin");
	for (int i = 0; i < sizeof(g_sSkinFree); i++)
	{
		int fits = 0;
		for (int cls = 1; cls <= 9; cls++)
		{
			fits += Skin_Fits(g_sSkinFree[i], cls) ? 1 : 0;
		}
		bool fitted = SkinFitted_Kind(g_sSkinFree[i]) != -1;
		TitanTest_Equal(fits, fitted ? 9 : 1, fitted ? "%s fits every class" : "%s fits one class", g_sSkinFreeNames[i]);
	}
	for (int i = 0; i < sizeof(g_sSkinFree) + sizeof(g_sSkinPlus); i++)
	{
		char model[SKIN_VALUE_MAX];
		strcopy(model, sizeof(model), i < sizeof(g_sSkinFree) ? g_sSkinFree[i] : g_sSkinPlus[i - sizeof(g_sSkinFree)]);
		SkinFitted_Resolve(model, sizeof(model), 1);
		TitanTest_Check(Titan_ModelAnimates(model), "%s has animations", model);
	}
	for (int cls = 1; cls <= 9; cls++)
	{
		int offered = 0;
		for (int i = 0; i < sizeof(g_sSkinFree); i++)
		{
			offered += Skin_Fits(g_sSkinFree[i], cls) ? 1 : 0;
		}
		TitanTest_Check(offered >= 2, "%s is offered its robot and plain skins, %d free", g_sClassNames[cls], offered);
	}
}

/** What a menu pick does, for a bot: save the choice for the current class and refresh. */
static void SkinLiveTest_Pick(int client, const char[] model)
{
	strcopy(g_sSkins[client][Skin_ClassIndex(client)], SKIN_VALUE_MAX, model);
	SkinApply_Refresh(client, true);
}

static void SkinLiveTest_Class(int client, int cls)
{
	if (cls == view_as<int>(TFClass_Spy))
	{
		// The Spy's bot disguises and cloaks on its own; the states are checked later.
		TF2_RemovePlayerDisguise(client);
		TF2_RemoveCondition(client, TFCond_Cloaked);
	}
	if (SkinApply_ForeignModel(client))
	{
		TitanTest_Fail("another plugin set a model on the bot", "%s: skins", g_sClassNames[cls]);
		return;
	}
	int health = GetClientHealth(client);
	int primary = GetPlayerWeaponSlot(client, 0);
	for (int i = 0; i < sizeof(g_sSkinFree) + sizeof(g_sSkinPlus); i++)
	{
		bool plus = i >= sizeof(g_sSkinFree);
		char model[SKIN_VALUE_MAX], name[64];
		strcopy(model, sizeof(model), plus ? g_sSkinPlus[i - sizeof(g_sSkinFree)] : g_sSkinFree[i]);
		strcopy(name, sizeof(name), plus ? g_sSkinPlusNames[i - sizeof(g_sSkinFree)] : g_sSkinFreeNames[i]);
		if (!Skin_Fits(model, cls))
		{
			continue;
		}
		SkinLiveTest_Pick(client, model);
		SkinFitted_Resolve(model, sizeof(model), cls);
		bool merge = Skin_BonesMatch(model, cls);
		SkinLiveTest_Shows(client, model, merge, "%s on %s", name, g_sClassNames[cls]);
		TitanTest_Check(view_as<int>(TF2_GetPlayerClass(client)) == cls && IsPlayerAlive(client)
			&& GetClientHealth(client) == health && GetPlayerWeaponSlot(client, 0) == primary,
			"%s on %s: same class, alive, same health and weapon, no respawn", name, g_sClassNames[cls]);
		SkinLiveTest_Pick(client, "");
		SkinLiveTest_Off(client, "%s off %s", name, g_sClassNames[cls]);
	}
	char shown[PLATFORM_MAX_PATH], weapon[128];
	SkinStatue_TestHat(client);
	for (int kind = 0; kind < sizeof(g_sStatueSkin); kind++)
	{
		SkinLiveTest_Pick(client, g_sStatueSkin[kind]);
		TitanTest_Check(SkinApply_LeavesStatue(client) && SkinStatue_Kind(client) == kind && SkinStatue_Shows(client, shown, sizeof(shown)),
			"%s on %s: the living body shows the statue model", g_sStatueSkin[kind], g_sClassNames[cls]);
		int hats = 0;
		int done = SkinCovers_Count(client, kind, hats);
		TitanTest_Check(hats > 0 && done == hats, "%s on %s: %d of %d hats match", g_sStatueSkin[kind], g_sClassNames[cls], done, hats);
		bool armed = SkinWeapons_Shows(client, kind, weapon, sizeof(weapon));
		TitanTest_Check(armed, "%s on %s: weapon matches: %s", g_sStatueSkin[kind], g_sClassNames[cls], weapon);
		SkinLiveTest_Pick(client, "");
		SkinLiveTest_Off(client, "%s off %s", g_sStatueSkin[kind], g_sClassNames[cls]);
		TitanTest_Check(SkinCovers_Clean(client), "%s off %s: the hats look normal", g_sStatueSkin[kind], g_sClassNames[cls]);
		TitanTest_Check(SkinWeapons_Clean(client), "%s off %s: the weapons look normal", g_sStatueSkin[kind], g_sClassNames[cls]);
	}
}

/** The skin is on and visible: wearable with the skin's model, player hidden, custom model only off the class skeleton. */
static void SkinLiveTest_Shows(int client, const char[] model, bool merge, const char[] fmt, any ...)
{
	char label[160], custom[PLATFORM_MAX_PATH];
	VFormat(label, sizeof(label), fmt, 5);
	int wearable = EntRefToEntIndex(g_iSkinWearable[client]);
	bool worn = wearable > MaxClients && IsValidEntity(wearable)
		&& GetEntProp(wearable, Prop_Send, "m_nModelIndexOverrides", _, 0) == PrecacheModel(model, true)
		&& GetEntPropEnt(wearable, Prop_Send, "m_hOwnerEntity") == client;
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", custom, sizeof(custom));
	TitanTest_Check(worn, "%s: skin wearable on the player", label);
	TitanTest_Check(GetEntProp(client, Prop_Send, "m_nRenderFX") == SKIN_RENDERFX_HIDDEN, "%s: class model hidden", label);
	if (merge)
	{
		TitanTest_Check(g_eSkinMode[client] == SkinMode_BoneMerge && custom[0] == '\0', "%s: merged on the class bones, no custom model", label);
	}
	else
	{
		TitanTest_Check(g_eSkinMode[client] == SkinMode_CustomModel && StrEqual(custom, model, false)
			&& GetEntProp(client, Prop_Send, "m_bUseClassAnimations") == 1, "%s: own skeleton, custom model with class animations", label);
	}
}

/** Nothing of the skin is on the player: the plain class model shows. */
static void SkinLiveTest_Off(int client, const char[] fmt, any ...)
{
	char label[160], custom[PLATFORM_MAX_PATH];
	VFormat(label, sizeof(label), fmt, 3);
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", custom, sizeof(custom));
	TitanTest_Check(g_eSkinMode[client] == SkinMode_None && g_iSkinWearable[client] == INVALID_ENT_REFERENCE
		&& custom[0] == '\0' && GetEntProp(client, Prop_Send, "m_nRenderFX") == 0, "%s: plain class model", label);
}

public Action Timer_SkinLiveTestSpy(Handle timer)
{
	int spy = GetClientOfUserId(g_iSkinTestSpy);
	if (spy == 0 || !IsPlayerAlive(spy))
	{
		TitanTest_Fail("the bot left or died", "spy states");
		TitanTest_End();
		return Plugin_Stop;
	}
	if (!TF2_IsPlayerInCondition(spy, TFCond_Disguised))
	{
		if (++g_iSkinTestWait < SKINTEST_MAX_WAIT)
		{
			return Plugin_Continue;
		}
		TitanTest_Fail("never disguised", "spy states");
		TitanTest_End();
		return Plugin_Stop;
	}
	SkinLiveTest_Spy(spy);
	TitanTest_End();
	return Plugin_Stop;
}

static void SkinLiveTest_Spy(int spy)
{
	char robot[] = "models/bots/spy/bot_spy.mdl";
	char merasmus[] = "models/bots/merasmus/merasmus.mdl";
	int health = GetClientHealth(spy);
	TF2_RemoveCondition(spy, TFCond_Cloaked);

	// #109: disguised, the disguise shows (the plain class model, as in stock TF2).
	SkinLiveTest_Off(spy, "spy disguised with Robot Spy");
	TitanTest_Check(!SkinApply_Showing(spy), "spy disguised: the skin waits");
	SkinLiveTest_Pick(spy, merasmus);
	SkinLiveTest_Off(spy, "spy disguised, Merasmus picked");
	TF2_RemovePlayerDisguise(spy);
	SkinLiveTest_Shows(spy, merasmus, false, "spy undisguised: Merasmus back");
	TitanTest_Equal(GetClientHealth(spy), health, "spy undisguised: same health");
	SkinLiveTest_Pick(spy, robot);
	SkinLiveTest_Shows(spy, robot, true, "spy: Robot Spy picked");

	// Cloak: nothing of the skin shows through it.
	TF2_AddCondition(spy, TFCond_Cloaked, 5.0);
	int wearable = EntRefToEntIndex(g_iSkinWearable[spy]);
	TitanTest_Check(TF2_IsPlayerInCondition(spy, TFCond_Cloaked) && wearable == -1
		&& GetEntProp(spy, Prop_Send, "m_nRenderFX") == SKIN_RENDERFX_HIDDEN, "spy cloaked: no skin wearable, model hidden");
	TF2_RemoveCondition(spy, TFCond_Cloaked);
	SkinLiveTest_Shows(spy, robot, true, "spy uncloaked: Robot Spy back");

	// Uber changes nothing.
	TF2_AddCondition(spy, TFCond_Ubercharged, 2.0);
	SkinLiveTest_Shows(spy, robot, true, "spy ubered: Robot Spy stays");
	TF2_RemoveCondition(spy, TFCond_Ubercharged);

	// Death: the ragdoll is made from the custom model, so the skin becomes it.
	ForcePlayerSuicide(spy);
	char custom[PLATFORM_MAX_PATH];
	GetEntPropString(spy, Prop_Send, "m_iszCustomModel", custom, sizeof(custom));
	TitanTest_Check(!IsPlayerAlive(spy) && StrEqual(custom, robot, false) && g_iSkinWearable[spy] == INVALID_ENT_REFERENCE
		&& GetEntProp(spy, Prop_Send, "m_nRenderFX") == 0, "spy dead: ragdoll model is Robot Spy, no wearable, not hidden");
	TF2_RespawnPlayer(spy);
	// Bots get no post_inventory_application handling (humans only): do what it does.
	SkinApply_Refresh(spy, true);
	TF2_RemovePlayerDisguise(spy);
	SkinLiveTest_Shows(spy, robot, true, "spy respawned: Robot Spy on again");

	SkinLiveTest_Pick(spy, "");
	SkinLiveTest_Off(spy, "spy: skin cleared");
}
