#!/bin/bash
set -eu
npm test
mkdir -p .cache
tar -czf "${1:-.cache/feed.tgz}" dist drizzle
