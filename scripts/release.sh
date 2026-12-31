#!/usr/bin/env bash
set -euo pipefail

# Release script for Prayer Path
# Builds the app and creates a GitHub Release with the .pbw file.
#
# Usage:
#   ./scripts/release.sh v1.0.0
#
# Prerequisites:
#   - gh CLI installed and authenticated
#   - Pebble SDK installed (pebble-tool + SDK 4.44)
#   - Node.js + npm

VERSION="${1:-}"
if [ -z "$VERSION" ]; then
  echo "Usage: $0 <version>"
  echo "Example: $0 v1.0.0"
  exit 1
fi

# Validate version format
if ! echo "$VERSION" | grep -qE '^v[0-9]+\.[0-9]+\.[0-9]+'; then
  echo "Error: Version must be in format vMAJOR.MINOR.PATCH (e.g. v1.0.0)"
  exit 1
fi

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"

echo "==> Building Prayer Path $VERSION ..."

# Ensure we're on main and up to date
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [ "$BRANCH" != "main" ]; then
  echo "Warning: Not on main branch (currently on '$BRANCH')."
  read -rp "Continue anyway? [y/N] " reply
  if [ "$reply" != "y" ] && [ "$reply" != "Y" ]; then
    exit 1
  fi
fi

# Check for uncommitted changes
if ! git diff-index --quiet HEAD --; then
  echo "Error: You have uncommitted changes. Commit or stash them first."
  exit 1
fi

# Build
echo "==> Building..."
npm run build

# Check the pbw exists
PBW="build/prayer-path.pbw"
if [ ! -f "$PBW" ]; then
  echo "Error: Build did not produce $PBW"
  exit 1
fi

echo "==> Build successful: $(ls -lh "$PBW" | awk '{print $5}')"

# Create git tag
echo "==> Creating tag $VERSION ..."
git tag -a "$VERSION" -m "Prayer Path $VERSION"
git push origin "$VERSION"

# Create GitHub Release
echo "==> Creating GitHub Release ..."
gh release create "$VERSION" \
  --title "Prayer Path $VERSION" \
  --notes "## Prayer Path $VERSION

See the [README](https://github.com/blackary/pebble-prayer-mate) for setup instructions.

### 📦 Downloads
- \`prayer-path.pbw\` — sideload via the Pebble phone app" \
  "$PBW"

echo "==> Done! Release created: https://github.com/blackary/pebble-prayer-mate/releases/tag/$VERSION"
