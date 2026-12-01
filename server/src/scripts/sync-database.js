// Compatibility shim for users who still run the old db:sync command directly.
console.warn('db:sync is deprecated; running tracked Sequelize migrations instead.');
require('./migrate');
