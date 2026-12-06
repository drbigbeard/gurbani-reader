#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "Xcode is required. Install it from the Mac App Store, open it once, then rerun this script." >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js 22 is required. Install the current Node.js 22 LTS release, then rerun this script." >&2
  exit 1
fi

npm ci

# Installs the pinned, checksummed database; a verified copy already in place is reused.
npm run corpus:install-release

npm run audit:rc
npm run ios:prepare
npm run ios:audit

echo
echo "The iOS project is prepared. Xcode will now open."
echo "Select the App target, choose your Personal Team under Signing & Capabilities, select your iPhone, and press Run."
open ios/App/App.xcodeproj
