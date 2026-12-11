#!/usr/bin/env python3
"""Build step: write heritage_config.js from the TROVE_API_KEY environment variable (never printed). Empty key = 'Trove key not set yet' mode."""
import os, sys, json
k = os.environ.get('TROVE_API_KEY', '').strip()
root = sys.argv[1] if len(sys.argv) > 1 else '.'
open(os.path.join(root, 'heritage_config.js'), 'w').write("/* GeoFossick single config place. Trove API v3 key is built into the app (Harrison's decision, 11 Dec 2026, no relay).\n   The key is visible to anyone who inspects the public build. Set TROVE_API_KEY and run scripts/write_heritage_config.py, or paste it here. */\nwindow.GF_CONFIG = Object.assign(window.GF_CONFIG || {}, { TROVE_API_KEY: %s });\n" % json.dumps(k))
print('Trove key state:', 'set' if k else 'not set')
