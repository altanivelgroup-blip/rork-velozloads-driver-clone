// HaulDirect clone only. Refuse inherited Veloz/Rork overrides at Expo config
// evaluation, before any native build configuration or project linking.
module.exports = ({ config }) => {
  if (Object.keys(process.env).some(key => /^(EXPO_PUBLIC_RORK_|VELOZ_)/i.test(key) && process.env[key])) {
    throw new Error('Legacy runtime environment is incompatible with the HaulDirect pilot.');
  }
  if (config.name !== 'HaulDirect Driver' || config.slug !== 'hauldirect-driver' ||
      config.scheme !== 'hauldirect-driver' ||
      config.android?.package !== 'com.altanivelgroup.hauldirect.driver' ||
      config.ios?.bundleIdentifier !== 'com.altanivelgroup.hauldirect.driver') {
    throw new Error('HaulDirect pilot app identity mismatch.');
  }
  return config;
};
