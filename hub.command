#!/bin/bash
# Mac 上双击打开看板（会弹出一个终端窗口，关掉窗口就关掉看板）
cd "$(dirname "$0")" && exec ./hub.sh "$@"
