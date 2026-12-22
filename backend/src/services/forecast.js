/**
 * Exponential-smoothing forecasts: Holt's linear trend with an optional
 * additive seasonal component (Holt-Winters). Parameters are chosen by a small
 * grid search that minimises one-step squared error, so the method adapts to
 * the series instead of relying on a fixed smoothing constant.
 */

const mean = (values) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);

const holtLinear = (values, horizon, alpha, beta) => {
  let level = values[0];
  let trend = values.length > 1 ? values[1] - values[0] : 0;
  let sse = 0;
  for (let i = 1; i < values.length; i += 1) {
    const prediction = level + trend;
    const error = values[i] - prediction;
    sse += error * error;
    const previousLevel = level;
    level = prediction + alpha * error;
    trend = trend + alpha * beta * error;
    if (!Number.isFinite(level) || !Number.isFinite(trend)) {
      return { predictions: [], sse: Infinity };
    }
    if (previousLevel === undefined) return { predictions: [], sse: Infinity };
  }
  const predictions = Array.from({ length: horizon }, (_, h) =>
    Math.max(0, level + (h + 1) * trend),
  );
  return { predictions, sse, level, trend };
};

const bestHoltLinear = (values, horizon) => {
  let best = null;
  for (let alpha = 0.1; alpha <= 0.91; alpha += 0.1) {
    for (let beta = 0.05; beta <= 0.51; beta += 0.05) {
      const result = holtLinear(values, horizon, alpha, beta);
      if (!best || result.sse < best.sse) {
        best = { ...result, alpha, beta };
      }
    }
  }
  return best;
};

const seasonalIndices = (values, seasonLength) => {
  const sums = Array.from({ length: seasonLength }, () => 0);
  const counts = Array.from({ length: seasonLength }, () => 0);
  values.forEach((value, index) => {
    sums[index % seasonLength] += value;
    counts[index % seasonLength] += 1;
  });
  const overall = mean(values);
  return sums.map((sum, index) => (counts[index] ? sum / counts[index] : 0) - overall);
};

/**
 * @returns {{ predictions: number[], method: string, sse: number }}
 */
const smoothingForecast = (values, horizon, { seasonLength = 0 } = {}) => {
  if (values.length < 2) {
    return { predictions: Array.from({ length: horizon }, () => values[0] || 0), method: 'moving_average', sse: 0 };
  }

  const canUseSeason =
    seasonLength > 1 && values.length >= seasonLength * 2 + 2;

  if (canUseSeason) {
    const season = seasonalIndices(values, seasonLength);
    const deseasonalized = values.map((value, index) => value - season[index % seasonLength]);
    const holt = bestHoltLinear(deseasonalized, horizon);
    const predictions = holt.predictions.map((value, index) =>
      Math.max(0, value + (season[(values.length + index) % seasonLength] || 0)),
    );
    return { predictions, method: 'holt_winters', sse: holt.sse };
  }

  const holt = bestHoltLinear(values, horizon);
  return { predictions: holt.predictions, method: 'holt_linear', sse: holt.sse };
};

module.exports = { smoothingForecast };
