/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'BukajizhangWidget',
  displayName: '咘咔记账',
  deploymentTarget: '16.2',
  bundleIdentifier: '.widget',
  frameworks: ['SwiftUI', 'WidgetKit', 'ActivityKit'],
  entitlements: {
    'com.apple.security.application-groups': ['group.com.bukajizhang.ledger'],
  },
  colors: {
    $widgetBackground: '#F5F6F6',
    $accent: '#0A84FF',
  },
};
