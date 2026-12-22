wow_install := env("WOW_INSTALL", "/mnt/c/Program Files (x86)/World of Warcraft")

# List the recipes
default:
    @just --list

# Install dependencies exactly as the lockfile records them
install:
    pnpm install --frozen-lockfile

# Download the headless Chromium that preview drives
chromium:
    node packages/cli/node_modules/playwright/cli.js install chromium

# Run the tests, optionally only those under the given paths
test *paths:
    node node_modules/vitest/vitest.mjs run {{ paths }}

# Typecheck every package
typecheck:
    node node_modules/typescript/bin/tsc -b

# Fail if any tracked file is Blizzard client data
no-client-files:
    git ls-files | node packages/extract/src/check-no-client-files-main.ts

# Run everything that must pass before a commit
check: test typecheck no-client-files

# Render an addon to a screenshot and a layout report; extra arguments go to the preview command
preview addon *args:
    node packages/cli/src/main.ts preview "{{ addon }}" --install "{{ wow_install }}" {{ args }}

# Regenerate client-data from the WoW install at $WOW_INSTALL
extract *args:
    node packages/extract/src/main.ts --install "{{ wow_install }}" {{ args }}
