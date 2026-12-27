'use strict';
const docs = require('./docs');
const payroll = require('./payroll');
const sales = require('./sales');
const inventory = require('./inventory');
const gl = require('./gl');
sales.register(docs); inventory.registerStockDoc(docs); gl.registerJournal(docs);
module.exports = {
  ...require('./core'),
  db: require('./db'), money: require('./money'), words: require('./words'), auth: require('./auth'), ledger: require('./ledger'),
  masters: require('./masters'), docs, payroll, sales, inventory, gl, zatca: require('./zatca'), wo: require('./workorders'),
  calendar: require('./calendar'), reports: require('./reports'), lists: require('./lists'), print: require('./print'), dash: require('./dashboard'), integrity: require('./integrity'), settings: require('./settings'), errors: require('./errors'),
};
