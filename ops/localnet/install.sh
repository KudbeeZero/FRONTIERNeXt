#!/usr/bin/env bash
# Install the official Algorand node into ~/frontier-localnet (Linux / WSL).
# No root needed. The archive is checked against the release's published hashes.
set -euo pipefail

VERSION="5.1.2"
SHARED="$HOME/frontier-localnet"
HOME_DIR="$HOME/${LOCALNET_HOME:-frontier-localnet}"
BASE="https://github.com/algorand/go-algorand/releases/download/v${VERSION}-stable"
ARCHIVE="node_stable_linux-amd64_${VERSION}.tar.gz"

# A second instance uses the programs already installed for the first.
if [ "$HOME_DIR" != "$SHARED" ] && [ ! -e "$HOME_DIR/bin" ] && [ -x "$SHARED/bin/algod" ]; then
  mkdir -p "$HOME_DIR"
  ln -s "$SHARED/bin" "$HOME_DIR/bin"
fi

if [ -x "$HOME_DIR/bin/algod" ] && [ -x "$HOME_DIR/bin/goal" ] && [ -x "$HOME_DIR/bin/kmd" ]; then
  echo "already installed: $("$HOME_DIR/bin/algod" -v | head -2 | tr '\n' ' ')"
  exit 0
fi

mkdir -p "$HOME_DIR/download"
cd "$HOME_DIR/download"
curl -fsSL -o "$ARCHIVE" "$BASE/$ARCHIVE"
curl -fsSL -o hashes "$BASE/hashes_stable_linux_amd64_${VERSION}"

# The hashes file lists several digest types; take the sha256 line for our archive.
expected="$(grep -E "^[0-9a-f]{64} [ *]?${ARCHIVE}\$" hashes | awk '{print $1}' | head -1)"
if [ -z "$expected" ]; then
  echo "could not find a sha256 for $ARCHIVE in the published hashes" >&2
  cat hashes >&2
  exit 1
fi
actual="$(sha256sum "$ARCHIVE" | awk '{print $1}')"
if [ "$expected" != "$actual" ]; then
  echo "checksum mismatch for $ARCHIVE" >&2
  exit 1
fi
echo "checksum ok"

tar -xzf "$ARCHIVE" -C "$HOME_DIR" ./bin/algod ./bin/goal ./bin/kmd ./bin/algokey 2>/dev/null \
  || tar -xzf "$ARCHIVE" -C "$HOME_DIR" bin/algod bin/goal bin/kmd bin/algokey
rm -f "$ARCHIVE"
echo "installed to $HOME_DIR/bin"
