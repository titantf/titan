// titan-tf2loadout: Valve's own VS Saxton Hale maps (#7056). The map's script puts
// its rules on a player's weapons once, when they spawn: a faster deploy of the
// melee weapon, double ubercharge, health for a Powerjack hit and so on. Weapons
// of ours can also come later (a locker, or a loadout the site answers after the
// spawn), so the script does that part again for them: every rule of
// a living mercenary but the first, which takes a skin from !skins off, and but
// the voice lines. Tested by game/tests/ff2-loadout-test.sp.

/* vssaxtonhale/__lizardlib/character_trait.nut: what it does on a spawn, for the classes that come straight from CharacterTrait. */
static const char SAXTON_CODE[] = "if(\"characterTraitsClasses\" in getroottable()&&IsValidPlayer(self)&&!IsBoss(self)&&self in characterTraits){\
local a=characterTraitsClasses,f=a[0],b=f.getbase(),k=[];\
foreach(t in characterTraits[self]){local c=t.getclass();if(c!=f&&c.getbase()==b)t.OnDiscard();else k.push(t)}\
characterTraits[self]<-k;\
foreach(c in a)if(c!=f&&c.getbase()==b)c().TryApply(self)}";

static ArrayList s_hLogged; // melee weapons the log named on this map
static char s_sMap[PLATFORM_MAX_PATH];

/** The player just got weapons of ours. Nothing on other maps. */
void Saxton_Apply(int client)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "vsh_", false) != 0 || FindEntityByClassname(-1, "logic_script") == -1)
	{
		return;
	}
	SetVariantString(SAXTON_CODE);
	AcceptEntityInput(client, "RunScriptCode");
	int melee = GetPlayerWeaponSlot(client, 2);
	char deploy[] = "single wep deploy time decreased";
	Address has = melee == -1 ? Address_Null : TF2Attrib_GetByName(melee, deploy);
	if (has == Address_Null)
	{
		return;
	}
	if (s_hLogged == null || !StrEqual(map, s_sMap))
	{
		delete s_hLogged;
		s_hLogged = new ArrayList();
		s_sMap = map;
	}
	int item = GetEntProp(melee, Prop_Send, "m_iItemDefinitionIndex");
	if (s_hLogged.FindValue(item) == -1)
	{
		s_hLogged.Push(item);
		LogMessage("Saxton Hale stats: melee item %d, map %s, deploy time x%.2f", item, map, TF2Attrib_GetValue(has));
	}
}
