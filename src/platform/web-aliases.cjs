/**
 * Modules that the web build replaces with files of this folder. Native never reads this list.
 * Used by metro.config.js and checked by scripts/test-pwa.cjs.
 */
const PACKAGES = {
  'expo-file-system': 'src/platform/file-system.web.ts',
  '@react-native-async-storage/async-storage': 'src/platform/async-storage.web.ts',
  'expo-keep-awake': 'src/platform/keep-awake.web.ts',
  // The entry of the package re-exports CommonJS, which Expo's tree shaking empties.
  '@legendapp/motion': 'node_modules/@legendapp/motion/lib/module/index.js',
};

/** Parts of react-native-web that are missing or do nothing. */
const REACT_NATIVE = {
  Alert: 'src/platform/alert.web.ts',
  BackHandler: 'src/platform/back-handler.web.ts',
};

/** Path of the replacement from the root of the project, or undefined to resolve as usual. */
function resolveWebModule(moduleName, origin) {
  if (Object.hasOwn(PACKAGES, moduleName)) return PACKAGES[moduleName];
  const name = /(?:^\.|^react-native-web\/dist)\/exports\/(\w+)$/.exec(moduleName)?.[1];
  if (!name) return undefined;
  if (Object.hasOwn(REACT_NATIVE, name)) return REACT_NATIVE[name];
  // Only the screens live in a centred column. Libraries need the real window.
  if (name === 'useWindowDimensions' && origin.startsWith('src/') && !origin.startsWith('src/platform/')) return 'src/platform/window-dimensions.web.ts';
  return undefined;
}

module.exports = { PACKAGES, REACT_NATIVE, resolveWebModule };
