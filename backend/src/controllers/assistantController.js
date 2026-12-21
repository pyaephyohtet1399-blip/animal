const assistantService = require('../services/assistantService');
const ApiError = require('../utils/apiError');

const ask = async (req, res, next) => {
  try {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 2 || question.length > 300) {
      throw new ApiError(422, 'question must be 2-300 characters', 'validation_error');
    }
    const data = await assistantService.query(req.user, question);
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

module.exports = { ask };
