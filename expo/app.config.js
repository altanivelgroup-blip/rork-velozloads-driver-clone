// The test profile installs alongside the existing Veloz Driver app.
module.exports = ({ config }) => {
  if (process.env.VELOZ_SIGNATURE_TEST !== '1') return config;
  return {
    ...config,
    name: 'Veloz Signature Test',
    scheme: 'veloz-signature-test',
    android: { ...config.android, package: 'com.velozos.driver.signaturecheck' },
  };
};
