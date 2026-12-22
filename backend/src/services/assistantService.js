const Survey = require('../models/Survey');
const Township = require('../models/Township');
const Townvg = require('../models/Townvg');
const Wardvillage = require('../models/Wardvillage');
const BigAnimalCategory = require('../models/BigAnimalCategory');
const SmallAnimalCategory = require('../models/SmallAnimalCategory');
const PoultryCategory = require('../models/PoultryCategory');
const BreedingCategory = require('../models/BreedingCategory');
const { buildSurveyScope } = require('../middleware/scope');
const analyticsService = require('./analyticsService');

const ANIMAL_KEYWORDS = [
  { type: 'breedingAnimals', label: 'မျိုးပွားတိရစ္ဆာန်', words: ['မျိုးပွား', 'breeding'] },
  {
    type: 'poultry',
    label: 'ကြက်/ဘဲ',
    words: ['ကြက်', 'ဘဲ', 'ငုံး', 'မန်ဒါလီ', 'poultry']
  },
  {
    type: 'smallAnimals',
    label: 'အသေးစားတိရစ္ဆာန်',
    words: ['ဆိတ်', 'သိုး', 'ဝက်', 'ခွေး', 'small']
  },
  { type: 'bigAnimals', label: 'နွား/ကျွဲ/မြင်း', words: ['နွား', 'ကျွဲ', 'မြင်း', 'big'] }
];

const TYPE_FIELDS = {
  bigAnimals: 'big',
  smallAnimals: 'small',
  poultry: 'poultry',
  breedingAnimals: 'breeding'
};

const CATEGORY_MODELS = [
  { type: 'bigAnimals', model: BigAnimalCategory },
  { type: 'smallAnimals', model: SmallAnimalCategory },
  { type: 'poultry', model: PoultryCategory },
  { type: 'breedingAnimals', model: BreedingCategory }
];

const METRIC_BY_TYPE = {
  bigAnimals: 'big',
  smallAnimals: 'small',
  poultry: 'poultry',
  breedingAnimals: 'breeding'
};

const detectAnimal = (question) => {
  const lower = question.toLowerCase();
  return (
    ANIMAL_KEYWORDS.find((entry) =>
      entry.words.some((word) => lower.includes(word.toLowerCase()))
    ) || null
  );
};

const detectIntent = (question) => {
  if (/အန္တရာယ်|ရောဂါ|risk|danger/i.test(question)) return 'risk';
  if (/မှား|ထူးဆန်း|သံသယ|anomaly|outlier/i.test(question)) return 'anomaly';
  if (/ခန့်မှန်း|ခန့်မှန်ချက်|forecast|လာမည့်|predict|next/i.test(question)) return 'forecast';
  if (/လစဉ်|နှစ်စဉ်|trend|တိုးတက်|ကာလအလိုက်/i.test(question)) return 'trend';
  if (/အများဆုံး|အမြင့်ဆုံး|အနည်းဆုံး|top|highest|most|ranking/i.test(question)) return 'top';
  return 'count';
};

const findLocation = async (question) => {
  const lists = await Promise.all([
    Township.find({}).select('tspCode tspName').lean(),
    Townvg.find({}).select('tvgCode tvgName').lean(),
    Wardvillage.find({}).select('wvCode wvName').lean()
  ]);
  const entries = [
    ...lists[0].map((d) => ({ level: 'township', code: d.tspCode, name: d.tspName, filter: { tspCode: d.tspCode } })),
    ...lists[1].map((d) => ({ level: 'tract', code: d.tvgCode, name: d.tvgName, filter: { tvgCode: d.tvgCode } })),
    ...lists[2].map((d) => ({ level: 'village', code: d.wvCode, name: d.wvName, filter: { wvCode: d.wvCode } }))
  ];
  return (
    entries
      .filter((entry) => entry.name && question.includes(entry.name))
      .sort((a, b) => b.name.length - a.name.length)[0] || null
  );
};

/** Category ids inside the detected animal group whose names match the question. */
const findCategoryFilter = async (question, animal) => {
  if (!animal) return null;
  const entry = CATEGORY_MODELS.find((c) => c.type === animal.type);
  if (!entry) return null;
  const categories = await entry.model.find({}).select('categoryId name').lean();

  // Longest full category name wins ("ဒေသနွား" beats the generic "နွား").
  const exact = categories
    .filter((category) => question.includes(category.name))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (exact) {
    return { type: animal.type, categoryIds: [exact.categoryId], names: [exact.name] };
  }

  const words = animal.words.filter((word) => question.includes(word));
  const matched = categories.filter((category) =>
    words.some((word) => category.name.includes(word))
  );
  if (!matched.length) return null;
  return {
    type: animal.type,
    categoryIds: matched.map((category) => category.categoryId),
    names: matched.map((category) => category.name)
  };
};

const aggregateRows = async (match, { animalType = null, categoryIds = null } = {}) => {
  const fields = animalType ? [animalType] : Object.keys(TYPE_FIELDS);
  const pipeline = [
    { $match: match },
    {
      $project: {
        surveyId: '$_id',
        rows: {
          $concatArrays: fields.map((field) => ({
            $map: {
              input: { $ifNull: [`$${field}`, []] },
              as: 'a',
              in: {
                type: TYPE_FIELDS[field],
                categoryId: '$$a.categoryId',
                count: '$$a.count'
              }
            }
          }))
        }
      }
    },
    { $unwind: '$rows' },
    ...(categoryIds && categoryIds.length
      ? [{ $match: { 'rows.categoryId': { $in: categoryIds } } }]
      : []),
    {
      $group: {
        _id: null,
        surveys: { $addToSet: '$surveyId' },
        animals: { $sum: '$rows.count' }
      }
    },
    { $project: { _id: 0, surveys: { $size: '$surveys' }, animals: 1 } }
  ];
  const [row] = await Survey.aggregate(pipeline).exec();
  return row || { surveys: 0, animals: 0 };
};

const formatNumber = (value) => Number(value || 0).toLocaleString('en-US');

/** Village with the largest count for one species group (or all animals). */
const rankVillagesByAnimal = async (match, animal) => {
  const field = animal?.type || null;
  const allTotal = {
    $add: ['bigAnimals', 'smallAnimals', 'poultry', 'breedingAnimals'].map(
      (name) => ({ $sum: `$${name}.count` })
    )
  };
  const [top] = await Survey.aggregate([
    { $match: match },
    {
      $project: {
        wvCode: 1,
        count: field ? { $sum: `$${field}.count` } : allTotal
      }
    },
    { $group: { _id: '$wvCode', animals: { $sum: '$count' } } },
    { $sort: { animals: -1 } },
    { $limit: 1 }
  ]).exec();
  if (!top) return null;
  const village = await Wardvillage.findOne({ wvCode: top._id }).select('wvName').lean();
  return { wvCode: top._id, wvName: village?.wvName ?? null, animals: top.animals };
};

const whereLabel = (location) =>
  location ? `${location.name} ${location.label}` : 'သင့်လက်အောက် နယ်မြေ';

const buildCountAnswer = (animal, location, counts, categoryFilter) => {
  const what = categoryFilter
    ? categoryFilter.names.join(', ')
    : animal
      ? animal.label
      : 'တိရစ္ဆာန်အားလုံး';
  return `${whereLabel(location)}အတွင်း ${what} စုစုပေါင်း ${formatNumber(counts.animals)} ကောင် ရှိပါတယ် (စာရင်း ${formatNumber(counts.surveys)} ခု)။`;
};

const buildRiskAnswer = (risk) => {
  const top = (risk.villages || []).slice(0, 5);
  if (!top.length) return 'အန္တရာယ်အကဲဖြတ်ရန် စာရင်းဒေတာ မရှိသေးပါ။';
  const lines = top.map((v, i) => `${i + 1}. ${v.wvCode} — ${v.riskScore}% (${v.riskLevel})`);
  return `အန္တရာယ်အမြင့်ဆုံး ကျေးရွာ ${top.length} ခု:\n${lines.join('\n')}\n\nအနီရောင် (critical/high) ကျေးရွာတွေကို ဦးစားပေး စစ်ဆေးသင့်ပါတယ်။`;
};

const buildAnomalyAnswer = (anomaly) => {
  if (!anomaly.flagged.length) {
    return 'ထူးဆန်းမှုမတွေ့ပါ။ ဒေတာအားလုံး ပုံမှန် အတိုင်းအတာအတွင်း ရှိနေပါတယ်။';
  }
  const top = anomaly.flagged
    .slice(0, 5)
    .map((v, i) => `${i + 1}. ${v.wvCode} — score ${v.anomalyScore} (${v.reasons.join(', ')})`);
  return `သံသယဖြစ်ဖွယ် ကျေးရွာ ${anomaly.flagged.length} ခု (စစ်ဆေးခဲ့ ${anomaly.checked} ခု):\n${top.join('\n')}\n\nဒီကျေးရွာတွေရဲ့ စာရင်းကို ပြန်စစ်ဖို့ အကြံပြုပါတယ်။`;
};

const buildForecastAnswer = (result) => {
  if (!result.forecast || !result.forecast.length) {
    return 'ခန့်မှန်းရန် ဒေတာ မလုံလောက်သေးပါ။';
  }
  const lines = result.forecast
    .slice(0, 3)
    .map((point) => `${point.period} → ${point.predicted} ကောင် (${point.lower}–${point.upper})`);
  return `လာမည့်ကာလ ခန့်မှန်းချက် (${result.method}):\n${lines.join('\n')}`;
};

const buildTrendAnswer = (result) => {
  if (!result.series || !result.series.length) {
    return 'ခွဲခြမ်းစစ်ဖို့ ဒေတာ မရှိသေးပါ။';
  }
  const lines = result.series
    .slice(-3)
    .map((row) => `${row.period}: ${row.total} ကောင် (စာရင်း ${row.surveys})`);
  return `နောက်ဆုံးကာလများ၏ အကောင်ရေ:\n${lines.join('\n')}`;
};

const query = async (user, question) => {
  const intent = detectIntent(question);
  const animal = detectAnimal(question);
  const location = await findLocation(question);
  const scope = { deletedAt: null, ...buildSurveyScope(user) };
  const entities = { animalType: animal?.type || null, location };

  if (intent === 'risk') {
    const risk = await analyticsService.riskMap(user);
    return { intent, entities, answer: buildRiskAnswer(risk), data: risk };
  }

  if (intent === 'anomaly') {
    const anomaly = await analyticsService.anomalies(user);
    return { intent, entities, answer: buildAnomalyAnswer(anomaly), data: anomaly };
  }

  if (intent === 'forecast') {
    const metric = METRIC_BY_TYPE[animal?.type] || 'total';
    const result = await analyticsService.forecast(user, {
      granularity: 'month',
      months: 6,
      metric
    });
    return { intent, entities, answer: buildForecastAnswer(result), data: result };
  }

  if (intent === 'trend') {
    const result = await analyticsService.trends(user, 'month');
    return { intent, entities, answer: buildTrendAnswer(result), data: result };
  }

  if (intent === 'top') {
    const match = { ...scope, ...(location ? location.filter : {}) };
    const top = await rankVillagesByAnimal(match, animal);
    const what = animal ? animal.label : 'တိရစ္ဆာန်';
    const answer = top
      ? `${what} အကောင်ရေ အများဆုံး ကျေးရွာက ${top.wvName ?? ''} (${top.wvCode}) ဖြစ်ပြီး ${formatNumber(top.animals)} ကောင် ရှိပါတယ်။`
      : 'စာရင်းဒေတာ မရှိသေးပါ။';
    return { intent, entities, answer, data: top };
  }

  const categoryFilter = await findCategoryFilter(question, animal);
  const match = { ...scope, ...(location ? location.filter : {}) };
  const counts = await aggregateRows(match, {
    animalType: animal?.type || null,
    categoryIds: categoryFilter?.categoryIds || null
  });

  return {
    intent,
    entities: { ...entities, categories: categoryFilter?.names || null },
    answer: buildCountAnswer(animal, location, counts, categoryFilter),
    data: {
      counts,
      animalType: animal?.type || null,
      categories: categoryFilter?.names || null,
      location
    }
  };
};

module.exports = { query, detectAnimal, detectIntent, findLocation };
