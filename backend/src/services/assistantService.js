const Survey = require('../models/Survey');
const Township = require('../models/Township');
const Townvg = require('../models/Townvg');
const Wardvillage = require('../models/Wardvillage');
const { buildSurveyScope } = require('../middleware/scope');
const analyticsService = require('./analyticsService');

const ANIMAL_KEYWORDS = [
  { type: 'breedingAnimals', label: 'မျိုးပွားတိရစ္ဆာန်', words: ['မျိုးပွား', 'breeding'] },
  { type: 'poultry', label: 'ကြက်/ဘဲ', words: ['ကြက်', 'ဘဲ', 'ငုံး', 'poultry'] },
  { type: 'smallAnimals', label: 'အိမ်မွေး/အသေးစား', words: ['ဆိတ်', 'သိုး', 'ဝက်', 'ခွေး', 'small'] },
  { type: 'bigAnimals', label: 'နွား/ကျွဲ/မြင်း', words: ['နွား', 'ကျွဲ', 'မြင်း', 'big'] }
];

const ANIMAL_LISTS = ['bigAnimals', 'smallAnimals', 'poultry', 'breedingAnimals'];

const detectAnimal = (question) => {
  const lower = question.toLowerCase();
  return ANIMAL_KEYWORDS.find((entry) => entry.words.some((word) => lower.includes(word.toLowerCase()))) || null;
};

const detectIntent = (question) => {
  if (/အန္တရာယ်|ရောဂါ|risk|danger/i.test(question)) return 'risk';
  if (/မှား|ထူးဆန်း|သံသယ|anomaly|outlier/i.test(question)) return 'anomaly';
  return 'count';
};

const locationFilter = (user) => {
  const scope = buildSurveyScope(user);
  if (scope.tspCode) return { tspCode: scope.tspCode };
  if (scope.wvCode) return { wvCode: scope.wvCode };
  return {};
};

const findLocation = async (question) => {
  const lists = await Promise.all([
    Township.find({}).select('tspCode tspName').lean(),
    Townvg.find({}).select('tvgCode tvgName tspCode').lean(),
    Wardvillage.find({}).select('wvCode wvName tvgCode tspCode').lean()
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

const animalTotalExpr = {
  $add: ANIMAL_LISTS.map((field) => ({ $sum: `$${field}.count` }))
};

const aggregateCounts = async (match, animalType) => {
  const [row] = await Survey.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        surveys: { $sum: 1 },
        total: { $sum: animalTotalExpr },
        animals: { $sum: animalType ? { $sum: `$${animalType}.count` } : animalTotalExpr }
      }
    },
    { $project: { _id: 0, surveys: 1, total: 1, animals: 1 } }
  ]).exec();
  return row || { surveys: 0, total: 0, animals: 0 };
};

const formatNumber = (value) => Number(value || 0).toLocaleString('en-US');

const buildCountAnswer = (animal, location, counts) => {
  const where = location ? `${location.name} ${location.label}` : 'သင့်လက်အောက် နယ်မြေ';
  const what = animal ? animal.label : 'တိရစ္ဆာန်အားလုံး';
  return `${where}အတွင်း ${what} စုစုပေါင်း ${formatNumber(animal ? counts.animals : counts.total)} ကောင် ရှိပါတယ် (စာရင်း ${formatNumber(counts.surveys)} ခု)။`;
};

const buildRiskAnswer = (risk) => {
  const top = (risk.villages || []).slice(0, 5);
  if (!top.length) return 'အန္တရာယ်အကဲဖြတ်ရန် စာရင်းဒေတာ မရှိသေးပါ။';
  const lines = top.map((v, i) => `${i + 1}. ${v.wvCode} — ${v.riskScore}% (${v.riskLevel})`);
  return `အန္တရာယ်အမြင့်ဆုံး ကျေးရွာ ${top.length} ခု:\n${lines.join('\n')}\n\nအနီရောင် (critical/high) ကျေးရွာတွေကို ဦးစားပေး စစ်ဆေးသင့်ပါတယ်။`;
};

const buildAnomalyAnswer = (anomaly) => {
  if (!anomaly.flagged.length) return 'ထူးဆန်းမှုမတွေ့ပါ။ ဒေတာအားလုံး ပုံမှန် အတိုင်းအတာအတွင်း ရှိနေပါတယ်။';
  const top = anomaly.flagged.slice(0, 5).map((v, i) => `${i + 1}. ${v.wvCode} — score ${v.anomalyScore} (${v.reasons.join(', ')})`);
  return `သံသယဖြစ်ဖွယ် ကျေးရွာ ${anomaly.flagged.length} ခု (စစ်ဆေးခဲ့ ${anomaly.checked} ခု):\n${top.join('\n')}\n\nဒီကျေးရွာတွေရဲ့ စာရင်းကို ပြန်စစ်ဖို့ အကြံပြုပါတယ်။`;
};

const query = async (user, question) => {
  const intent = detectIntent(question);
  const animal = detectAnimal(question);
  const location = await findLocation(question);

  if (intent === 'risk') {
    const risk = await analyticsService.riskMap(user);
    return { intent, entities: { animalType: animal?.type || null, location }, answer: buildRiskAnswer(risk), data: risk };
  }

  if (intent === 'anomaly') {
    const anomaly = await analyticsService.anomalies(user);
    return { intent, entities: { animalType: animal?.type || null, location }, answer: buildAnomalyAnswer(anomaly), data: anomaly };
  }

  const match = { deletedAt: null, ...buildSurveyScope(user), ...locationFilter(user), ...(location ? location.filter : {}) };
  const counts = await aggregateCounts(match, animal?.type);
  return {
    intent,
    entities: { animalType: animal?.type || null, location },
    answer: buildCountAnswer(animal, location, counts),
    data: { counts, animalType: animal?.type || null, location }
  };
};

module.exports = { query, detectAnimal, detectIntent, findLocation };
