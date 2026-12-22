const analyticsService = require('../services/analyticsService');
const ApiError = require('../utils/apiError');

const GRANULARITIES = ['day', 'month', 'year'];

const anomalies = async (req, res, next) => {
  try {
    const data = await analyticsService.anomalies(req.user);
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

const riskMap = async (req, res, next) => {
  try {
    const data = await analyticsService.riskMap(req.user);
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

const trends = async (req, res, next) => {
  try {
    const granularity = req.query.granularity || 'month';
    if (!GRANULARITIES.includes(granularity)) {
      throw new ApiError(422, 'granularity must be day, month or year', 'validation_error');
    }
    const data = await analyticsService.trends(req.user, granularity);
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

const forecast = async (req, res, next) => {  try {
    const granularity = req.query.granularity || 'month';
    if (!GRANULARITIES.includes(granularity)) {
      throw new ApiError(422, 'granularity must be day, month or year', 'validation_error');
    }
    const months = Number(req.query.months || 6);
    if (!Number.isInteger(months) || months < 1 || months > 24) {
      throw new ApiError(422, 'months must be an integer between 1 and 24', 'validation_error');
    }
    const metric = req.query.metric || 'total';
    if (!analyticsService.FORECAST_METRICS.includes(metric)) {
      throw new ApiError(422, `metric must be one of: ${analyticsService.FORECAST_METRICS.join(', ')}`, 'validation_error');
    }
    const data = await analyticsService.forecast(req.user, { granularity, months, metric });
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

const compare = async (req, res, next) => {
  try {
    const granularity = req.query.granularity || 'year';
    if (!GRANULARITIES.includes(granularity)) {
      throw new ApiError(422, 'granularity must be day, month or year', 'validation_error');
    }
    const data = await analyticsService.comparePeriods(req.user, { granularity });
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
};

module.exports = { anomalies, riskMap, trends, forecast, compare };
