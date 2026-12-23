const { withGradleProperties } = require('expo/config-plugins');

const KEY = 'AsyncStorage_db_size_in_MB';

// AsyncStorage stops saving at 6 MB by default. Years of reading plus the copies kept for
// syncing can go past that. It is a ceiling, not space taken in advance.
module.exports = function withStorageSize(config, sizeMb = 256) {
  return withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter((item) => item.type !== 'property' || item.key !== KEY);
    cfg.modResults.push({ type: 'property', key: KEY, value: String(sizeMb) });
    return cfg;
  });
};
