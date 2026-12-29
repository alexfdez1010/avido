const path = require('node:path');

const { getDefaultConfig } = require('expo/metro-config');
const { withUniwindConfig } = require('uniwind/metro');

const { resolveWebModule } = require('./src/platform/web-aliases.cjs');

const config = getDefaultConfig(__dirname);
// The server and the web build are separate projects with their own files.
config.resolver.blockList = [].concat(config.resolver.blockList ?? [], new RegExp(`^${path.join(__dirname, '(server|web)').replaceAll('/', '\\/')}\\/.*`));

module.exports = withUniwindConfig(config, {
  cssEntryFile: './src/global.css',
  dtsFile: './uniwind-types.d.ts',
  extraThemes: ['dark'],
});

const resolveWithUniwind = module.exports.resolver.resolveRequest;
module.exports.resolver.resolveRequest = (context, moduleName, platform) => {
  // See the comment in the replacement file.
  if (moduleName === 'decode-uri-component' && context.originModulePath.includes(`${path.sep}query-string${path.sep}`)) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'src/platform/decode-uri-component.cjs') };
  }
  if (platform === 'web') {
    // Uniwind 1.12 exports this native-only wrapper without a web implementation.
    if (moduleName === './exports/InputAccessoryView' && context.originModulePath.includes('react-native-web')) {
      return context.resolveRequest(context, moduleName, platform);
    }
    const file = resolveWebModule(moduleName, path.relative(__dirname, context.originModulePath));
    if (file) return { type: 'sourceFile', filePath: path.join(__dirname, file) };
  }
  return resolveWithUniwind(context, moduleName, platform);
};
