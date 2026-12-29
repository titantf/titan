// The disposable sentries part of buffs-test.sp (titantf/titan#3467): never more than two for each player.
//
//   bufftest sentries   the Engineer of "bufftest" gets a sentry, then disposable ones, and buys the upgrade from a list
//                       of Machine Attacks, where TF2 would sell it 18 times. Then auto-upgrade is on: it leaves the
//                       upgrade alone, and buys one level after a refund (#5133). buffs.sh reads its log lines
//
// The sentries are made here and not placed, as a bot has no keys. TF2's event is fired as at a real one.

#define SENTRY_LIST "scripts/ma_pu/mvm_pu.txt"
#define SENTRY_COST 740
#define SENTRY_SLOT 5 // the build PDA
#define SENTRY_AUTO 45 // seconds: auto-upgrade asks for 10 upgrades each half second, and the list is long

int g_iSentry[5];

Action SentrySteps(int step)
{
	switch (step)
	{
		case 80:
		{
			if (!Here(g_iEngineer))
			{
				Check(false, "sentries: the Engineer is not in the game");
				return End();
			}
			SentryList(SENTRY_LIST);
			g_iSentry[0] = SentryBuilt(false);
			g_iWait = 1;
		}
		case 81, 82, 83, 84:
		{
			int at = step - 80;
			g_iSentry[at] = SentryBuilt(true);
			int most = at < 2 ? at : 2;
			Check(SentryCount(true) == most, "%d disposable built: %d stand, should be %d", at, SentryCount(true), most);
			Check(SentryCount(false) == 1, "the normal sentry stays");
			Check(SentryStands(g_iSentry[at]), "the new one stays");
			Check(at < 3 || !SentryStands(g_iSentry[at - 2]), "the oldest is the one that goes");
			g_iWait = 1;
		}
		case 85:
		{
			Check(SentryCount(true) == 2, "still two later: %d", SentryCount(true));
			for (int i = 0; i < sizeof(g_iSentry); i++)
			{
				if (SentryStands(g_iSentry[i]))
				{
					RemoveEntity(EntRefToEntIndex(g_iSentry[i]));
				}
			}
			Gift(g_iEngineer, GIFT);
			int place = SentryPlace();
			Check(place > 0, "the upgrade is place %d of %s", place, SENTRY_LIST);
			SentryStation(true); // one visit: TF2 takes back only what was bought in it
			SentryBuy(place, 1, SENTRY_COST, "the first level");
			SentryBuy(place, 1, 0, "one more level");
			SentryBuy(place, 3, 0, "three more levels");
			SentryBuy(place, -1, -SENTRY_COST, "the level sold");
			SentryBuy(place, 3, SENTRY_COST, "three levels at once, of which one counts");
			SentryStation(false);
			Gift(g_iEngineer, GIFT * 10);
			SetEntProp(g_iEngineer, Prop_Send, "m_bInUpgradeZone", 1); // there auto-upgrade buys at any time
			LogMessage("UPTEST auto-upgrade on, the player has the sentries");
			FakeClientCommand(g_iEngineer, "sm_autoupgrade on");
			g_iWait = SENTRY_AUTO;
		}
		case 86:
		{
			LogMessage("UPTEST auto-upgrade: %d cash left, now a refund", Cash(g_iEngineer));
			Script(g_iEngineer, "self.GrantOrRemoveAllUpgrades(true, true)");
			g_iWait = SENTRY_AUTO;
		}
		case 87:
		{
			LogMessage("UPTEST auto-upgrade: %d cash left at the end", Cash(g_iEngineer));
			FakeClientCommand(g_iEngineer, "sm_autoupgrade off");
			SetEntProp(g_iEngineer, Prop_Send, "m_bInUpgradeZone", 0);
			Script(g_iEngineer, "self.GrantOrRemoveAllUpgrades(true, true)");
			SentryList("scripts/items/mvm_upgrades.txt");
			return End();
		}
	}
	return Plugin_Continue;
}

void SentryList(const char[] path)
{
	int rules = FindEntityByClassname(-1, "tf_gamerules");
	if (rules == -1)
	{
		rules = CreateEntityByName("tf_gamerules");
		DispatchSpawn(rules);
	}
	SetVariantString(path);
	AcceptEntityInput(rules, "SetCustomUpgradesFile");
}

int SentryBuilt(bool disposable)
{
	float at[3];
	GetClientAbsOrigin(g_iEngineer, at);
	at[0] += 80.0;
	int sentry = CreateEntityByName("obj_sentrygun");
	DispatchKeyValueVector(sentry, "origin", at);
	SetEntProp(sentry, Prop_Send, "m_iTeamNum", GetClientTeam(g_iEngineer));
	DispatchSpawn(sentry);
	SetEntPropEnt(sentry, Prop_Send, "m_hBuilder", g_iEngineer);
	SetEntProp(sentry, Prop_Send, "m_bDisposableBuilding", disposable ? 1 : 0);
	Event event = CreateEvent("player_builtobject", true);
	event.SetInt("userid", GetClientUserId(g_iEngineer));
	event.SetInt("object", 2);
	event.SetInt("index", sentry);
	event.Fire();
	return EntIndexToEntRef(sentry);
}

/** Marked to go counts as gone: TF2 deletes it at the end of the frame, before the players get their lists. */
bool SentryStands(int ref)
{
	int sentry = EntRefToEntIndex(ref);
	return sentry != -1 && !(GetEntProp(sentry, Prop_Data, "m_iEFlags") & 1);
}

int SentryCount(bool disposable)
{
	int count = 0;
	int sentry = -1;
	while ((sentry = FindEntityByClassname(sentry, "obj_sentrygun")) != -1)
	{
		count += SentryStands(EntIndexToEntRef(sentry)) && GetEntPropEnt(sentry, Prop_Send, "m_hBuilder") == g_iEngineer
			&& (GetEntProp(sentry, Prop_Send, "m_bDisposableBuilding") != 0) == disposable ? 1 : 0;
	}
	return count;
}

/** Its place in the list, as TF2 counts: the item upgrades come first. */
int SentryPlace()
{
	KeyValues list = new KeyValues("upgrades");
	int place = -1, count = 0;
	char name[64];
	if (list.ImportFromFile(SENTRY_LIST) && list.JumpToKey("ItemUpgrades") && list.GotoFirstSubKey())
	{
		do
		{
			list.GetString("attribute", name, sizeof(name));
			place = StrEqual(name, "engy disposable sentries") ? count : place;
			count++;
		}
		while (list.GotoNextKey());
	}
	delete list;
	return place;
}

void SentryStation(bool open)
{
	SetEntProp(g_iEngineer, Prop_Send, "m_bInUpgradeZone", open ? 1 : 0);
	Send(g_iEngineer, open ? "MvM_UpgradesBegin" : "MvM_UpgradesDone", -1);
}

/** As the station does it. `cost` 0: TF2 must not take cash. */
void SentryBuy(int place, int levels, int cost, const char[] what)
{
	int before = Cash(g_iEngineer);
	KeyValues kv = new KeyValues("MVM_Upgrade");
	kv.JumpToKey("upgrade", true);
	kv.SetNum("itemslot", SENTRY_SLOT);
	kv.SetNum("upgrade", place);
	kv.SetNum("count", levels);
	kv.Rewind();
	FakeClientCommandKeyValues(g_iEngineer, kv);
	delete kv;
	int paid = before - Cash(g_iEngineer);
	Check(paid == cost, "%s: paid %d, should be %d", what, paid, cost);
}
