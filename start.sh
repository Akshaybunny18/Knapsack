#!/usr/bin/env sh
# Starts Knapsack in the background and opens it as an app window (macOS / Linux).
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Knapsack needs Node.js 18 or newer: https://nodejs.org"; exit 1; }
nohup node server.js --open >/dev/null 2>&1 &
