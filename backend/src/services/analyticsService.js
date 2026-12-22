const Survey = require('../models/Survey');
const { buildSurveyScope } = require('../middleware/scope');
const { isolationForestScores } = require('./isolationForest');
const { smoothingForecast } = require('./forecast');

const villageTotalsPipeline = (match) => [
  { $match: match },
  {
    $group: {
      _id: '$wvCode',
      tspCode: { $first: '$tspCode' },
      surveys: { $sum: 1 },
      big: { $sum: { $sum: '$bigAnimals.count' } },
      small: { $sum: { $sum: '$smallAnimals.count' } },
      poultry: { $sum: { $sum: '$poultry.count' } },
      breeding: { $sum: { $sum: '$breedingAnimals.count' } }
    }
  },
  {
    $project: {
      _id: 0,
      wvCode: '$_id',
      tspCode: 1,
      surveys: 1,
      big: 1,
      small: 1,
      poultry: 1,
      breeding: 1,
      total: { $add: ['$big', '$small', '$poultry', '$breeding'] }
    }
  },
  { $sort: { wvCode: 1 } }
];

const mean = (values) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0);

const stdDev = (values) => {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1));
};

const quantile = (sorted, q) => {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
};

// Statistical anomaly baseline (z-score + IQR fence). Designed to be swapped with
// an Isolation Forest later without changing the API shape.
const anomalies = async (user, zThreshold = 2.5) => {
  const match = { deletedAt: null, ...buildSurveyScope(user) };
  const villages = await Survey.aggregate(villageTotalsPipeline(match)).allowDiskUse(true).exec();
  const totals = villages.map((v) => v.total).sort((a, b) => a - b);
  const m = mean(totals);
  const sd = stdDev(totals);
  const q1 = quantile(totals, 0.25);
  const q3 = quantile(totals, 0.75);
  const iqr = q3 - q1;
  const lower = q1 - 1.5 * iqr;
  const upper = q3 + 1.5 * iqr;

  const features = villages.map((v) => [v.total, v.big, v.small, v.poultry, v.breeding]);
  const mlScores = isolationForestScores(features);

  const flagged = villages
    .map((v, index) => {
      const z = sd > 0 ? (v.total - m) / sd : 0;
      const mlScore = Math.round(mlScores[index] * 100);
      const reasons = [];
      if (Math.abs(z) >= zThreshold) reasons.push('zscore_outlier');
      if (v.total > upper || v.total < lower) reasons.push('iqr_outlier');
      if (mlScore >= 65 && villages.length >= 10) reasons.push('isolation_forest');
      return {
        ...v,
        zScore: Number(z.toFixed(2)),
        mlScore,
        anomalyScore: Math.min(100, Math.max(Math.round(Math.abs(z) * 25), mlScore)),
        reasons
      };
    })
    .filter((v) => v.reasons.length)
    .sort((a, b) => b.anomalyScore - a.anomalyScore);

  return {
    flagged,
    checked: villages.length,
    methods: ['zscore_iqr', 'isolation_forest'],
    stats: {
      mean: Math.round(m),
      std: Math.round(sd),
      median: Math.round(quantile(totals, 0.5)),
      q1: Math.round(q1),
      q3: Math.round(q3),
      zThreshold
    }
  };
};

const SPECIES_WEIGHT = { big: 1, small: 1.2, poultry: 1.5, breeding: 1.3 };const riskLevel = (score) => (score >= 75 ? 'critical' : score >= 50 ? 'high' : score >= 25 ? 'medium' : 'low');

// Explainable density-based risk score (0-100) per village. Poultry carries the
// highest weight because of fast-spreading diseases (e.g. avian influenza).
const riskMap = async (user) => {
  const match = { deletedAt: null, ...buildSurveyScope(user) };
  const villages = await Survey.aggregate(villageTotalsPipeline(match)).allowDiskUse(true).exec();
  if (!villages.length) {
    return { villages: [], summary: { total: 0, critical: 0, high: 0, medium: 0, low: 0 } };
  }

  const weighted = villages.map((v) => ({
    ...v,
    weightedLoad:
      v.big * SPECIES_WEIGHT.big +
      v.small * SPECIES_WEIGHT.small +
      v.poultry * SPECIES_WEIGHT.poultry +
      v.breeding * SPECIES_WEIGHT.breeding
  }));
  const loads = weighted.map((v) => v.weightedLoad);
  const maxLoad = Math.max(...loads);
  const minLoad = Math.min(...loads);
  const spread = Math.max(maxLoad - minLoad, 1);

  const scored = weighted
    .map((v) => {
      const density = (v.weightedLoad - minLoad) / spread;
      const score = Math.round(density * 100);
      return {
        wvCode: v.wvCode,
        tspCode: v.tspCode,
        surveys: v.surveys,
        total: v.total,
        weightedLoad: Math.round(v.weightedLoad),
        riskScore: score,
        riskLevel: riskLevel(score),
        factors: {
          density: Number(density.toFixed(2)),
          poultryShare: v.total ? Number((v.poultry / v.total).toFixed(2)) : 0
        }
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore);

  const summary = scored.reduce(
    (acc, v) => {
      acc[v.riskLevel] += 1;
      return acc;
    },
    { critical: 0, high: 0, medium: 0, low: 0 }
  );

  return { villages: scored, summary: { total: scored.length, ...summary } };
};

const trendPipeline = (match, granularity) => [
  { $match: match },
  {
    $group: {
      _id: {
        $dateToString: {
          format: granularity === 'year' ? '%Y' : granularity === 'day' ? '%Y-%m-%d' : '%Y-%m',
          date: '$createdAt'
        }
      },
      surveys: { $sum: 1 },
      big: { $sum: { $sum: '$bigAnimals.count' } },
      small: { $sum: { $sum: '$smallAnimals.count' } },
      poultry: { $sum: { $sum: '$poultry.count' } },
      breeding: { $sum: { $sum: '$breedingAnimals.count' } }
    }
  },
  { $sort: { _id: 1 } },
  {
    $project: {
      _id: 0,
      period: '$_id',
      surveys: 1,
      big: 1,
      small: 1,
      poultry: 1,
      breeding: 1,
      total: { $add: ['$big', '$small', '$poultry', '$breeding'] }
    }
  }
];

const trends = async (user, granularity = 'month') => {
  const match = { deletedAt: null, ...buildSurveyScope(user) };
  const series = await Survey.aggregate(trendPipeline(match, granularity)).allowDiskUse(true).exec();
  return { granularity, series };
};

const linearRegression = (values) => {
  const n = values.length;
  if (n < 2) return { slope: 0, intercept: values[0] || 0, r2: 0, residualStd: 0 };
  const xMean = (n - 1) / 2;
  const yMean = mean(values);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    num += (i - xMean) * (values[i] - yMean);
    den += (i - xMean) ** 2;
  }
  const slope = den ? num / den : 0;
  const intercept = yMean - slope * xMean;
  const predicted = values.map((_, i) => intercept + slope * i);
  const ssRes = values.reduce((sum, value, i) => sum + (value - predicted[i]) ** 2, 0);
  const ssTot = values.reduce((sum, value) => sum + (value - yMean) ** 2, 0);
  const r2 = ssTot ? 1 - ssRes / ssTot : 0;
  const residualStd = Math.sqrt(ssRes / Math.max(1, n - 2));
  return { slope, intercept, r2, residualStd };
};

const shiftPeriod = (period, offset, granularity) => {
  if (granularity === 'year') return String(Number(period) + offset);
  if (granularity === 'day') {
    const date = new Date(`${period}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }
  const [year, month] = period.split('-').map(Number);
  const total = year * 12 + (month - 1) + offset;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
};

const FORECAST_METRICS = ['total', 'big', 'small', 'poultry', 'breeding'];const forecast = async (user, { granularity = 'month', months = 6, metric = 'total' } = {}) => {
  const { series } = await trends(user, granularity);
  if (!series.length) {
    return { method: 'insufficient_data', granularity, metric, history: [], forecast: [] };
  }

  const values = series.map((row) => Number(row[metric] || 0));
  const last = values[values.length - 1];

  let predictions;
  let method;
  let r2 = 0;
  let band = stdDev(values) * 0.5;

  if (values.length < 3) {
    method = 'moving_average';
    const average = Math.round(mean(values));
    predictions = Array.from({ length: months }, () => average);
    band = stdDev(values);
  } else if (values.length < 5) {
    const { slope, intercept, r2: fitR2, residualStd } = linearRegression(values);
    method = 'linear_regression';
    r2 = fitR2;
    band = residualStd * 1.5;
    predictions = Array.from({ length: months }, (_, i) =>
      Math.max(0, Math.round(intercept + slope * (values.length + i)))
    );
  } else {
    const seasonLength = granularity === 'month' ? 12 : granularity === 'day' ? 7 : 0;
    const smoothed = smoothingForecast(values, months, { seasonLength });
    method = smoothed.method;
    predictions = smoothed.predictions.map((value) => Math.max(0, Math.round(value)));
    band = Math.sqrt(smoothed.sse / Math.max(1, values.length - 2)) * 1.5;
  }

  const forecastRows = predictions.map((predicted, i) => ({
    period: shiftPeriod(series[series.length - 1].period, i + 1, granularity),
    predicted,
    lower: Math.max(0, Math.round(predicted - band)),
    upper: Math.round(predicted + band)
  }));

  const growthRate =
    last > 0 && forecastRows.length
      ? Number((((forecastRows[0].predicted - last) / last) * 100).toFixed(1))
      : 0;

  return {
    method,
    granularity,
    metric,
    growthRatePerPeriod: growthRate,
    r2: Number(r2.toFixed(3)),
    history: series.map((row) => ({ period: row.period, value: Number(row[metric] || 0) })),
    forecast: forecastRows
  };
};

const COMPARE_METRICS = ['surveys', 'villages', 'big', 'small', 'poultry', 'breeding', 'total'];

const comparePipeline = (match, granularity) => [
  { $match: match },
  {
    $group: {
      _id: {
        $dateToString: {
          format: granularity === 'year' ? '%Y' : '%Y-%m',
          date: '$createdAt'
        }
      },
      surveys: { $sum: 1 },
      villages: { $addToSet: '$wvCode' },
      big: { $sum: { $sum: '$bigAnimals.count' } },
      small: { $sum: { $sum: '$smallAnimals.count' } },
      poultry: { $sum: { $sum: '$poultry.count' } },
      breeding: { $sum: { $sum: '$breedingAnimals.count' } }
    }
  },
  { $sort: { _id: 1 } },
  {
    $project: {
      _id: 0,
      period: '$_id',
      surveys: 1,
      villages: { $size: '$villages' },
      big: 1,
      small: 1,
      poultry: 1,
      breeding: 1,
      total: { $add: ['$big', '$small', '$poultry', '$breeding'] }
    }
  }
];

/**
 * Period-over-period comparison (e.g. 2025 vs 2026): counts per period plus
 * signed deltas and percentages. Decreases are negative; a zero base yields a
 * null percentage instead of a fake 100%.
 */
const comparePeriods = async (user, { granularity = 'year' } = {}) => {
  const match = { deletedAt: null, ...buildSurveyScope(user) };
  const series = await Survey.aggregate(comparePipeline(match, granularity))
    .allowDiskUse(true)
    .exec();

  const changes = [];
  for (let i = 1; i < series.length; i += 1) {
    const previous = series[i - 1];
    const current = series[i];
    const delta = {};
    for (const metric of COMPARE_METRICS) {
      const before = Number(previous[metric] || 0);
      const after = Number(current[metric] || 0);
      const difference = after - before;
      delta[metric] = {
        value: difference,
        percent: before ? Number(((difference / before) * 100).toFixed(1)) : null
      };
    }
    changes.push({ from: previous.period, to: current.period, delta });
  }

  return {
    granularity,
    series,
    changes,
    hasComparisonData: series.length > 1,
    note:
      series.length > 1
        ? null
        : 'နှိုင်းယှဉ်ရန် ကာလ ၂ ခုကျော် ဒေတာ မလုံလောက်သေးပါ။'
  };
};

module.exports = {
  anomalies,
  riskMap,
  trends,
  forecast,
  comparePeriods,
  FORECAST_METRICS,
  COMPARE_METRICS
};
