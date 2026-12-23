/**
 * Xcode 26.2+ / Swift 6.2.3 workaround for expo-modules-jsi.
 *
 * Error:
 *   JavaScriptObject.swift:946: error: sending 'slot' risks causing data races
 *
 * Upstream issue: https://github.com/expo/expo/issues/52754
 * Remove this script once Expo ships the fix in expo-modules-jsi.
 */
const fs = require('fs');
const path = require('path');

const file = path.join(
  __dirname,
  '..',
  'node_modules',
  'expo-modules-jsi',
  'apple',
  'Sources',
  'ExpoModulesJSI',
  'Runtime',
  'Values',
  'JavaScriptObject.swift'
);

if (!fs.existsSync(file)) {
  console.log('[patch-expo-jsi] expo-modules-jsi not installed, skip');
  process.exit(0);
}

let source = fs.readFileSync(file, 'utf8');

if (source.includes('let slotAddress = UInt(bitPattern: slot)')) {
  console.log('[patch-expo-jsi] already patched');
  process.exit(0);
}

const before = `    // The isolated closure below runs synchronously on this thread.
    nonisolated(unsafe) let slot = buffer.baseAddress!
    expo.emplaceUndefined(slot)
    defer {
      expo.destroyValues(slot, 1)
    }`;

const after = `    let slot = buffer.baseAddress!
    // Pass the address as a plain integer so the isolated closure doesn't capture a non-Sendable pointer.
    // The isolated closure below runs synchronously on this thread.
    let slotAddress = UInt(bitPattern: slot)
    expo.emplaceUndefined(slot)
    defer {
      expo.destroyValues(slot, 1)
    }`;

const beforeEncode = `      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot), runtime)
      }`;

const afterEncode = `      try JavaScriptActor.assumeIsolated {
        let slot = UnsafeMutablePointer<facebook.jsi.Value>(bitPattern: slotAddress)!
        try encode(JavaScriptValue.Slot(slot), runtime)
      }`;

if (!source.includes(before) || !source.includes(beforeEncode)) {
  console.warn(
    '[patch-expo-jsi] WARNING: JavaScriptObject.swift shape changed; Xcode 26.2+ Swift 6.2 sendability patch was NOT applied. Verify upstream expo-modules-jsi fix or update scripts/patch-expo-jsi.js.'
  );
  process.exit(0);
}

source = source.replace(before, after).replace(beforeEncode, afterEncode);
fs.writeFileSync(file, source);
console.log('[patch-expo-jsi] patched JavaScriptObject.swift');
