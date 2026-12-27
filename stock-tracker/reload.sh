#!/usr/bin/env bash
set -euo pipefail

uuid=stock-tracker@local
gnome-extensions disable "$uuid"
for attempt in {1..30}; do
    if gnome-extensions list --inactive | grep -Fxq "$uuid"; then
        break
    fi
    sleep 0.1
done
gnome-extensions enable "$uuid"

for attempt in {1..30}; do
    if gnome-extensions list --active | grep -Fxq "$uuid"; then
        echo "Stock Tracker is active. Sign out and back in to load changed JavaScript."
        exit 0
    fi
    sleep 0.1
done

echo "Stock Tracker did not become active." >&2
gnome-extensions info "$uuid" >&2
exit 1
