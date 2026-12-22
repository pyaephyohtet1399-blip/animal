const assistantService = require('../services/assistantService');
const geminiAssistantService = require('../services/geminiAssistantService');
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

/** Gemini function-calling entry point for reporting photo detections. */
const detect = async (req, res, next) => {
  try {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 2 || message.length > 500) {
      throw new ApiError(422, 'message must be 2-500 characters', 'validation_error');
    }
    const data = await geminiAssistantService.detect(message);
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

/** Conversational assistant with database tools and chat history. */
const chat = async (req, res, next) => {
  try {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 2 || message.length > 1000) {
      throw new ApiError(422, 'message must be 2-1000 characters', 'validation_error');
    }
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    if (history.length > 20) {
      throw new ApiError(422, 'history must contain at most 20 messages', 'validation_error');
    }
    const data = await geminiAssistantService.chat(req.user, message, history);
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

module.exports = { ask, detect, chat };
