#!/bin/sh
# What the tests that use a real database (modules/*/integration) need: Drizzle and the PostgreSQL
# driver in node_modules, and a stand-in for the SDK, whose `define…()` only give a mark to what they
# take. Nothing is saved: the repository has no package.json, an extension runs in a project.
set -eu
cd "$(dirname "$0")/.."
npm install --no-save --no-package-lock --no-audit --no-fund drizzle-orm@1.0.0-rc.5 drizzle-kit@1.0.0-rc.5 pg@8
sdk=node_modules/@repo/extension-sdk
mkdir -p "$sdk"
echo '{"name":"@repo/extension-sdk","version":"0.0.0","type":"module","exports":"./index.js"}' > "$sdk/package.json"
echo 'export const defineTable = (table) => table;' > "$sdk/index.js"
