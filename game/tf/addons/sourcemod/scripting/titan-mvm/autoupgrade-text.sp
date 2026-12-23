// titan-mvm auto-upgrade: what chat says about it (titantf/titan#1550). Used by autoupgrade-say.sp.
//
// Each text is one chat line behind the tag and fits the bytes TF2 shows of a line
// (tests/test-titan-mvm-autoupgrade.sp). A command has the blue it has in the chat tips.

#include <titan/common/tag>

#define AUTO_TEXT_SWITCH "\x074BDEFF!autoupgrade" ... TITAN_TAG_TEXT_COLOR
#define AUTO_TEXT_ORDER "\x074BDEFF!upgradeorder" ... TITAN_TAG_TEXT_COLOR

// Turned on, and at the start of a mission with it on.
#define AUTO_TEXT_ON "Auto-upgrade is on: your cash buys your class's upgrades for you. Type " ... AUTO_TEXT_SWITCH ... " to turn it off."
#define AUTO_TEXT_ON_ORDER "Type " ... AUTO_TEXT_ORDER ... " to choose what it buys first: weapons, body, canteen or single upgrades."

// Turned off.
#define AUTO_TEXT_OFF "Auto-upgrade is off: you buy your own upgrades. Type " ... AUTO_TEXT_SWITCH ... " to turn it on."
#define AUTO_TEXT_OFF_ORDER "With it on, " ... AUTO_TEXT_ORDER ... " sets what it buys first."

// At the start of a mission with it off.
#define AUTO_TEXT_START_OFF "Auto-upgrade is off. It can spend your MvM cash on your class's upgrades for you: type " ... AUTO_TEXT_SWITCH ... " to turn it on."

// A Machine Attacks map has the station on another class's list; %s is that class (#1596).
#define AUTO_TEXT_HELD "Auto-upgrade: the station has the %s upgrades now. Your cash waits for your own class's list or one for everyone."

// !upgradeorder while it is off.
#define AUTO_TEXT_ORDER_WAITS "Auto-upgrade is off, so this order waits. Type " ... AUTO_TEXT_SWITCH ... " to turn it on."
