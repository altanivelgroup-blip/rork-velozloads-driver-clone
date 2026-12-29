// Isolated integration checkpoint: do not load the inherited Rork Metro
// wrapper or its linked project/toolkit runtime in this standalone test.
const { getDefaultConfig } = require('expo/metro-config');
module.exports = getDefaultConfig(__dirname);
