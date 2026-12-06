'use strict';

// Backward-compatible entry point for services and tests.
// The implementation lives under core/planner/ so planner concerns can be
// split into focused modules without changing existing require paths.
module.exports = require('./planner/index.js');
