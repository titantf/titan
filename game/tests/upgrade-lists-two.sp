// Of upgrade-lists-test.sp (titantf/titan#7007, #6866): the custom weapons of the Soldier stay in their slot through
// everything that hands out TF2's kit: batches of auto-upgrade, resupplies, upgrades bought by hand, a refund and a
// respawn. With the real titan-robotweapons and titan-tf2loadout (upgrade-lists-weapons.sh), one after the other:
//
//   their Titan loadout      also picked: a custom weapon, which has to wait for it
//   a robot weapon           taken while that loadout weapon was in their hands
//   a custom weapon          with both of those gone
//
// Every frame looks at the slot before the game runs: that is what players were sent for the frame before. TF2's own
// weapon there is a fault, and so is another copy of ours after an upgrade or a resupply.

#define TWO_LOADOUT "{'weapons':[{'classType':3,'slot':0,'entityClass':'tf_weapon_rocketlauncher','title':'Test Launcher','inventoryId':'7007','source':'robot','defindex':205,'scale':1.0,'maxDurability':100000,'durability':100000,'attrs':[{'id':2,'value':1.5}]}]}"
#define TWO_NO_LOADOUT "{'weapons':[]}"
#define TWO_STAT "damage bonus"
/** A phase: so many seconds of auto-upgrade, then a refund and buys by hand. */
#define TWO_AUTO 11
/** Before a refund. While a wave runs TF2 refunds nothing, and it stays this. */
#define TWO_CASH 7

static const char g_sTwo[][] = { "Titan loadout", "robot weapon", "custom weapon" };

bool g_bTwo;
bool g_bTwoAgain;       // another copy of ours may come now: a refund, a new life
int g_iTwoPhase;
int g_iTwoSecond;
int g_iTwoRef;          // what was in the slot in the last frame
int g_iTwoOwn[2];       // TF2's own weapon: quality and level
int g_iTwoFrames;
int g_iTwoWrong;        // frames with TF2's own weapon or none
int g_iTwoMade;         // times that another copy of ours came
int g_iTwoAway;         // frames with another weapon in their hands
float g_flTwoStat;

public void OnGameFrame()
{
	if (!g_bTwo || !Here(g_iSoldier))
	{
		return;
	}
	int weapon = GetPlayerWeaponSlot(g_iSoldier, 0);
	g_iTwoFrames++;
	if (weapon == -1 || Two_IsOwn(weapon))
	{
		g_iTwoWrong++;
		if (g_iTwoWrong <= 5)
		{
			LogMessage("UPTEST wrong: %s: TF2's weapon in the slot, item %d, second %d", g_sTwo[g_iTwoPhase], Two_Item(weapon), g_iTwoSecond);
		}
		return;
	}
	if (EntIndexToEntRef(weapon) != g_iTwoRef)
	{
		g_iTwoRef = EntIndexToEntRef(weapon);
		if (!g_bTwoAgain)
		{
			g_iTwoMade++;
			LogMessage("UPTEST wrong: %s: made again, item %d, second %d", g_sTwo[g_iTwoPhase], Two_Item(weapon), g_iTwoSecond);
		}
	}
	if (GetEntPropEnt(g_iSoldier, Prop_Send, "m_hActiveWeapon") != weapon)
	{
		g_iTwoAway++;
	}
}

int Two_Item(int weapon)
{
	return weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
}

bool Two_IsOwn(int weapon)
{
	return GetEntProp(weapon, Prop_Send, "m_iEntityQuality") == g_iTwoOwn[0] && GetEntProp(weapon, Prop_Send, "m_iEntityLevel") == g_iTwoOwn[1];
}

void Two_Do(const char[] format, any ...)
{
	char command[600];
	VFormat(command, sizeof(command), format, 2);
	ServerCommand("%s", command);
	ServerExecute();
}

void Two_Start()
{
	FakeClientCommand(g_iSoldier, "sm_autoupgrade off");
	Clear(g_iSoldier);
	TF2_RespawnPlayer(g_iSoldier);
	int own = GetPlayerWeaponSlot(g_iSoldier, 0);
	g_iTwoOwn[0] = own == -1 ? -1 : GetEntProp(own, Prop_Send, "m_iEntityQuality");
	g_iTwoOwn[1] = own == -1 ? -1 : GetEntProp(own, Prop_Send, "m_iEntityLevel");
	g_iTwoPhase = 0;
	g_iTwoSecond = 0;
	LogMessage("UPTEST two weapons start");
}

/** The refund button of the station. TF2 counts the cash again with it, on some maps to less than they had. */
static void Two_Refund()
{
	SetCash(g_iSoldier, TWO_CASH);
	Station(g_iSoldier, true);
	KeyValues kv = new KeyValues("MVM_Respec");
	FakeClientCommandKeyValues(g_iSoldier, kv);
	delete kv;
	Station(g_iSoldier, false);
}

/** The weapon of this phase comes. It is there when TF2's kit is, not a moment later. */
static void Two_Begin()
{
	g_bTwo = false;
	switch (g_iTwoPhase)
	{
		case 0:
		{
			Two_Do("test_custom_choose %d 0 siege-bell", g_iSoldier);
			Two_Do("test_robot_loadout %d \"%s\"", g_iSoldier, TWO_LOADOUT);
			TF2_RegeneratePlayer(g_iSoldier);
		}
		case 1: Two_Do("test_robot_take %d", g_iSoldier);
		case 2:
		{
			Two_Do("test_robot_none %d", g_iSoldier);
			Two_Do("test_robot_loadout %d \"%s\"", g_iSoldier, TWO_NO_LOADOUT);
			TF2_RegeneratePlayer(g_iSoldier);
		}
	}
	int weapon = GetPlayerWeaponSlot(g_iSoldier, 0);
	int item = Two_Item(weapon);
	g_flTwoStat = Attribute(g_iSoldier, 0, TWO_STAT);
	Check(weapon != -1 && !Two_IsOwn(weapon) && item == (g_iTwoPhase == 2 ? 18 : 205) && g_flTwoStat != NO_ATTR,
		"%s: in the slot in the same frame as TF2's kit (item %d, %s %.2f)", g_sTwo[g_iTwoPhase], item, TWO_STAT, g_flTwoStat);
	if (weapon != -1)
	{
		SetEntPropEnt(g_iSoldier, Prop_Send, "m_hActiveWeapon", weapon);
	}
	g_iTwoRef = weapon == -1 ? 0 : EntIndexToEntRef(weapon);
	g_iTwoFrames = 0;
	g_iTwoWrong = 0;
	g_iTwoMade = 0;
	g_iTwoAway = 0;
	g_bTwoAgain = false;
	g_bTwo = true;
}

/** Every second. True when it is over. */
bool Two_Tick()
{
	if (!Here(g_iSoldier))
	{
		Check(false, "the Soldier is alive for the %s", g_sTwo[g_iTwoPhase]);
		return true;
	}
	SetEntProp(g_iSoldier, Prop_Send, "m_bInUpgradeZone", 1);
	int second = g_iTwoSecond++;
	if (second == 0)
	{
		Two_Begin();
		FakeClientCommand(g_iSoldier, "sm_autoupgrade on");
	}
	if (second < TWO_AUTO)
	{
		SetCash(g_iSoldier, CASH);
		if (second % 2 == 1)
		{
			TF2_RegeneratePlayer(g_iSoldier); // as a resupply does
		}
		return false;
	}
	switch (second - TWO_AUTO)
	{
		case 0:
		{
			FakeClientCommand(g_iSoldier, "sm_autoupgrade off");
			Check(g_iTwoMade == 0, "%s: the same one through auto-upgrade and resupplies, made again %d times", g_sTwo[g_iTwoPhase], g_iTwoMade);
			g_bTwoAgain = true;
			Two_Refund();
			Check(Cash(g_iSoldier) != TWO_CASH, "%s: the station refunds, cash %d then %d", g_sTwo[g_iTwoPhase], TWO_CASH, Cash(g_iSoldier));
		}
		case 1:
		{
			float stat = Attribute(g_iSoldier, 0, TWO_STAT);
			Check(FloatAbs(stat - g_flTwoStat) < 0.001, "%s: its own stat after the refund is %.2f, as before %.2f", g_sTwo[g_iTwoPhase], stat, g_flTwoStat);
			g_bTwoAgain = false;
			BuyOne(g_iSoldier, g_bExt ? "extended_soldier" : g_bOwn ? "mvm_pu_soldier" : "mvm_pu_scout", g_bExt ? STOCK : 0, false);
		}
		case 2: TF2_RegeneratePlayer(g_iSoldier);
		case 3:
		{
			StillHas(g_iSoldier, g_sTwo[g_iTwoPhase]);
			Check(g_iTwoMade == 0, "%s: the same one after a buy by hand and a resupply, made again %d times", g_sTwo[g_iTwoPhase], g_iTwoMade);
			g_bTwoAgain = true;
			TF2_RespawnPlayer(g_iSoldier);
		}
		case 4:
		{
			StillHas(g_iSoldier, "a new life");
			Check(g_iTwoFrames > 600 && g_iTwoWrong == 0, "%s: in the slot in every frame, TF2's own in %d of %d", g_sTwo[g_iTwoPhase], g_iTwoWrong, g_iTwoFrames);
			Check(g_iTwoAway == 0, "%s: in their hands in every frame, not in %d", g_sTwo[g_iTwoPhase], g_iTwoAway);
			Two_Refund();
			g_bTwo = false;
			g_iTwoSecond = 0;
			return ++g_iTwoPhase >= sizeof(g_sTwo);
		}
	}
	return false;
}

void Two_Stop()
{
	g_bTwo = false;
	LogMessage("UPTEST two weapons stop");
	FakeClientCommand(g_iSoldier, "sm_autoupgrade off");
	Two_Do("test_custom_choose %d 0 \"\"", g_iSoldier);
	Two_Do("test_robot_none %d", g_iSoldier);
	Two_Do("test_robot_loadout %d \"%s\"", g_iSoldier, TWO_NO_LOADOUT);
}

/** Nothing of ours is picked any more: the next kit brings TF2's own weapon back. */
void Two_Check()
{
	TF2_RegeneratePlayer(g_iSoldier);
	int weapon = Here(g_iSoldier) ? GetPlayerWeaponSlot(g_iSoldier, 0) : -1;
	Check(weapon != -1 && Two_IsOwn(weapon), "with nothing picked they have TF2's own weapon again (item %d)", Two_Item(weapon));
}
