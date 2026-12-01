const { param } = require('express-validator');

function allowOnly(source, fields) {
  const accepted = new Set(fields);
  return (req, res, next) => {
    const unknown = Object.keys(req[source] || {}).filter(key => !accepted.has(key));
    if (unknown.length) return res.status(400).json({ error: `Unexpected ${source} field(s): ${unknown.join(', ')}.` });
    next();
  };
}

const numericIdParam = param('id').isInt({ min: 1 }).withMessage('ID must be a positive integer.');

module.exports = { allowOnly, numericIdParam };
