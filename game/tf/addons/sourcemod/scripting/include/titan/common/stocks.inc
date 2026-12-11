// Every shared stock of the foundation (docs/game/ARCHITECTURE.md §10.1.1). Domains
// may include this or single files; they never edit them (additions are a
// foundation change). Requires titan-api for the chat helpers.
#if defined _titan_common_stocks_included
 #endinput
#endif
#define _titan_common_stocks_included

#include <titan/common/string>
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/time>
#include <titan/common/handle>
#include <titan/common/entity>
#include <titan/common/tf2>
#include <titan/common/color>
#include <titan/common/particle>
#include <titan/common/chat>
#include <titan/common/motd>
