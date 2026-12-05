// A stand-in for MAME's logmacro.h: its logging macros, which log nothing here. UGM's own work (MIT OR Apache-2.0).
#pragma once
#define LOG_GENERAL (1U << 0)
#define LOGMASKED(mask, ...) do { } while (0)
#define LOG(...) do { } while (0)
