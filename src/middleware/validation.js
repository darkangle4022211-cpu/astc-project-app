/**
 * Input Validation Rules using express-validator
 */
const { body, param, query } = require('express-validator');
const { validationResult } = require('express-validator');

/**
 * Middleware to check validation results and return errors
 */
function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const errorDetails = errors.array().map(e => ({ field: e.path, message: e.msg }));
    return res.status(400).json({
      error: errorDetails.map(e => e.message).join(', ') || 'Validation failed',
      details: errorDetails
    });
  }
  next();
}

const registerRules = [
  body('email')
    .isEmail().withMessage('Valid email is required')
    .normalizeEmail(),
  body('password')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter')
    .matches(/[0-9]/).withMessage('Password must contain at least one number'),
  body('confirmPassword')
    .custom((value, { req }) => {
      if (value !== req.body.password) throw new Error('Passwords do not match');
      return true;
    }),
  body('fullName')
    .trim()
    .isLength({ min: 2, max: 100 }).withMessage('Full name must be 2-100 characters')
    .escape(),
];

const loginRules = [
  body('email').trim().notEmpty().withMessage('Email or username is required'),
  body('password').notEmpty().withMessage('Password is required'),
];

const submissionRules = [
  body('weekNumber')
    .isInt({ min: 1, max: 16 }).withMessage('Week number must be between 1 and 16'),
];

const remarksRules = [
  body('remarks')
    .trim()
    .isLength({ min: 1, max: 5000 }).withMessage('Remarks must be 1-5000 characters'),
];

const switchRequestRules = [
  body('targetProjectId')
    .notEmpty().withMessage('Target project is required'),
  body('reason')
    .trim()
    .isLength({ min: 10, max: 2000 }).withMessage('Reason must be 10-2000 characters'),
];

const projectRules = [
  body('title')
    .trim()
    .isLength({ min: 3, max: 200 }).withMessage('Title must be 3-200 characters'),
  body('domain')
    .trim()
    .notEmpty().withMessage('Domain is required'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 5000 }),
];

const milestoneRules = [
  body('weekNumber')
    .isInt({ min: 1, max: 16 }).withMessage('Week number must be between 1 and 16'),
  body('expectedTasks')
    .trim()
    .isLength({ min: 5, max: 5000 }).withMessage('Expected tasks must be 5-5000 characters'),
];

module.exports = {
  validate,
  registerRules,
  loginRules,
  submissionRules,
  remarksRules,
  switchRequestRules,
  projectRules,
  milestoneRules,
};
