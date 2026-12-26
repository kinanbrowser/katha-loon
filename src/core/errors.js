'use strict';
/** Error with a stable code; the UI translates `code` via i18n (errors.<code>). */
class AppError extends Error {
  constructor(code, params = {}) { super(code); this.code = code; this.params = params; }
}
const fail = (code, params) => { throw new AppError(code, params); };
module.exports = { AppError, fail };
