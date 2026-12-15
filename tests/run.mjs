// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

// tests/run.mjs — runs the unit tests of the kernel, from the repository root:
//
//   node tests/run.mjs          all the tests, one line per suite
//   node tests/run.mjs Bus      one module, every assertion shown
//
// The exit code is 1 when a test fails.

import {results} from './kernel.mjs'

const REGISTRY = [
  {name: 'Bus', file: './test-bus.mjs'},
  {name: 'WController', file: './test-w-controller.mjs'},
  {name: 'Tasks', file: './test-tasks.mjs'},
  {name: 'Router', file: './test-router.mjs'},
  {name: 'Config', file: './test-config.mjs'},
  {name: 'Fields', file: './test-fields.mjs'},
  {name: 'Secrets', file: './test-secrets.mjs'},
  {name: 'Session', file: './test-session.mjs'},
  {name: 'Css', file: './test-css.mjs'},
  {name: 'Events', file: './test-events.mjs'},
  {name: 'Iconset', file: './test-iconset.mjs'},
  {name: 'SvgPath', file: './test-svg-path.mjs'},
  {name: 'Utils', file: './test-utils.mjs'},
  {name: 'Markdown', file: './test-markdown.mjs'},
  {name: 'Search', file: './test-search.mjs'},
  {name: 'Debug', file: './test-debug.mjs'},
  {name: 'Requests', file: './test-requests.mjs'},
  {name: 'Google', file: './test-google.mjs'},
  {name: 'Pending', file: './test-pending.mjs'},
  {name: 'GameUtils', file: './test-game-utils.mjs'},
  {name: 'Gpu', file: './test-gpu.mjs'},
  {name: 'Spatial', file: './test-spatial.mjs'},
  {name: 'ObjectPool', file: './test-object-pool.mjs'},
  {name: 'DriveConfig', file: './test-drive-config.mjs'},
  {name: 'DriveSheet', file: './test-drive-sheet.mjs'},
  {name: 'DriveFiles', file: './test-drive-files.mjs'},
  {name: 'DriveText', file: './test-drive-text.mjs'},
  {name: 'GoogleTasks', file: './test-google-tasks.mjs'},
  {name: 'HomeAssistant', file: './test-home-assistant.mjs'},
  {name: 'Mqtt', file: './test-mqtt.mjs'},
  {name: 'DocTool', file: './test-doc-tool.mjs'},
]

const target = process.argv[2] ?? null
const entries = target === null ? REGISTRY : REGISTRY.filter(e => e.name.toLowerCase() === target.toLowerCase())

if (entries.length === 0) {
  console.error(`❓ Unknown module: "${target}"`)
  console.error(`   Available: ${REGISTRY.map(e => e.name).join(', ')}`)
  process.exit(1)
}

for (const entry of entries) { await import(entry.file) }

const verbose = target !== null
let totalPassed = 0
let totalFailed = 0

for (const suite of results) {
  totalPassed += suite.passed
  totalFailed += suite.failed
  const icon = suite.failed === 0 ? '✅' : '❌'
  if (verbose || suite.failed > 0) {
    console.log(`\n📦 ${suite.label}`)
    for (const line of suite.lines) { console.log(line) }
    console.log(`   ${icon} ${suite.passed} passed, ${suite.failed} failed`)
  } else {
    console.log(`${icon} ${suite.label.padEnd(48)} ${suite.passed} ✅`)
  }
}

console.log(`\n${'─'.repeat(56)}`)
const green = totalFailed === 0
console.log(`${green ? '✅' : '❌'} Total: ${totalPassed} passed, ${totalFailed} failed`)
if (!green) { process.exit(1) }
