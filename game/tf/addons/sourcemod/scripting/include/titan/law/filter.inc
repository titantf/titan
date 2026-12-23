// Compiled LawFilter: the fixed-size form of the server-normalised `LawFilter`
// (packages/game-contract/src/law.ts) that Law_CompileFilter (law/compile.inc)
// fills once and Law_CompiledMatches (law/match.inc) evaluates on hot paths.
// Part of the frozen law interface, included by <titan/law>.
#if defined _titan_law_filter_included
 #endinput
#endif
#define _titan_law_filter_included

#define LAW_MAX_IDS 32
#define LAW_MAX_NAMES 8     // map and target name rules per list
#define LAW_NAME_LEN 64
#define LAW_SET_LEN 512     // "|name|name|" lower-case, as many names as fit (enum structs allow 1-D arrays only)
#define LAW_MAPS_LEN 512    // LAW_MAX_NAMES slots of LAW_NAME_LEN

enum LawCompare { LawCompare_None = 0, LawCompare_Eq, LawCompare_Gte, LawCompare_Lte };

enum struct LawIdSet
{
	int any[LAW_MAX_IDS];
	int anyCount;
	int none[LAW_MAX_IDS];
	int noneCount;
}

enum struct LawNameSet
{
	char any[LAW_SET_LEN];
	int anyCount;
	char none[LAW_SET_LEN];
	int noneCount;
}

/** One player side (`self` or `target`) of a filter. */
enum struct LawPlayerFilter
{
	bool present;
	int classMask;        // bit (1 << TFClassType)
	int teamMask;         // bit (1 << team index: 1 spectator, 2 red, 3 blue)
	int state;            // 0 any, 1 alive, 2 dead
	int condAll[LAW_MAX_IDS];
	int condAllCount;
	int condNone[LAW_MAX_IDS];
	int condNoneCount;
	LawIdSet weapons;
	LawNameSet weaponClasses;
	// target only
	int kind;             // 0 any, 1 robot (any bot), 2 human (a real player)
	int giant;            // 0 any, 1 a giant (Titan_IsGiant), 2 not a giant
	bool allowSelf;
	bool sameTeam;
	LawCompare distanceOp;
	float distance;       // legacy units (hammer units / 20)
	char names[LAW_MAPS_LEN];         // slot i at offset i * LAW_NAME_LEN; any of them is enough
	int nameFlags[LAW_MAX_NAMES];     // bit0 contains, bit1 case-sensitive
	int nameCount;
}

/** `placement.scope`: exactly N players alive (all / own team / other team) at a two-player event. */
#define LAW_PLACEMENT_NONE 0
#define LAW_PLACEMENT_ALL 1
#define LAW_PLACEMENT_MY 2
#define LAW_PLACEMENT_OTHER 3

enum struct LawCompiledFilter
{
	bool valid;           // false: no filter, or one this plugin can't read in full; it never matches
	LawPlayerFilter self;
	LawPlayerFilter target;
	LawIdSet killTypes;
	LawIdSet damageTypes;
	bool crit;            // critical hits only (Law_GetEventCrit)
	int maxDuration;      // complete_mission within this many seconds, 0 = any
	LawNameSet gamemodes;
	char mapAny[LAW_MAPS_LEN];        // slot i at offset i * LAW_NAME_LEN
	int mapAnyFlags[LAW_MAX_NAMES];   // bit0 contains, bit1 case-sensitive
	int mapAnyWave[LAW_MAX_NAMES];    // -1 = any wave
	int mapAnyCount;
	char mapNone[LAW_MAPS_LEN];
	int mapNoneFlags[LAW_MAX_NAMES];
	int mapNoneWave[LAW_MAX_NAMES];
	int mapNoneCount;
	// team counts: [0]=team [1]=teamAlive [2]=enemyTeam [3]=enemyTeamAlive [4]=red [5]=redAlive
	// [6]=blue [7]=blueAlive [8]=total [9]=totalAlive
	LawCompare countOp[10];
	int countValue[10];
	int placementScope;   // LAW_PLACEMENT_*
	int placementAlive;
}

/** Lower-case in place: name sets are stored and looked up lower-case. */
stock void Law_Lower(char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		text[i] = CharToLower(text[i]);
	}
}
