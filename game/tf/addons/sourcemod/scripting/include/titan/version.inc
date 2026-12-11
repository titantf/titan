// Plugin version of the titan-* plugins (myinfo.version). CI may overwrite this
// file with the build number (scripts/game/compile.sh --version X.Y.Z.N).
#if defined _titan_version_included
 #endinput
#endif
#define _titan_version_included

#if !defined TITAN_VERSION
 #define TITAN_VERSION "3.1.0-dev"
#endif
