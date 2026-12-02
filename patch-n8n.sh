#!/bin/bash
set -e

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PATCH_SRC="$REPO_DIR/patches/n8n-telegram"
N8N_TG_DIR="/usr/lib/node_modules/n8n/node_modules/n8n-nodes-base/dist/nodes/Telegram"

if [ ! -d "$N8N_TG_DIR" ]; then
    echo "ERROR: n8n Telegram node not found at $N8N_TG_DIR"
    echo "Make sure n8n is installed: npm install -g n8n"
    exit 1
fi

echo "==> applying n8n Telegram patch (Rich HTML support)"

# backup originals if not already backed up
for f in Telegram.node.js GenericFunctions.js; do
    if [ ! -f "$N8N_TG_DIR/$f.bak" ]; then
        cp "$N8N_TG_DIR/$f" "$N8N_TG_DIR/$f.bak"
        echo "  backed up $f"
    else
        echo "  $f.bak already exists, skipping backup"
    fi
    cp "$PATCH_SRC/$f" "$N8N_TG_DIR/$f"
    echo "  patched $f"
done

echo "==> patch applied successfully"
