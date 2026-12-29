// query-string 7 (used by expo-router) calls require() on decode-uri-component and expects a
// function. The first fixed release, 0.5.1, is ES module only, so hand over its default export.
module.exports = require('decode-uri-component').default;
