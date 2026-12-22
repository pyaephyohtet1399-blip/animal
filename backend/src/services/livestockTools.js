const { Type } = require('@google/genai');

const Survey = require('../models/Survey');
const Township = require('../models/Township');
const Townvg = require('../models/Townvg');
const Wardvillage = require('../models/Wardvillage');
const BigAnimalCategory = require('../models/BigAnimalCategory');
const SmallAnimalCategory = require('../models/SmallAnimalCategory');
const PoultryCategory = require('../models/PoultryCategory');
const BreedingCategory = require('../models/BreedingCategory');
const { buildSurveyScope } = require('../middleware/scope');

/**
 * Read-only, scoped functions Gemini can call. Every function receives the
 * authenticated user and only queries data that user is allowed to see.
 * Gemini never gets a raw query interface - it can only call these handlers.
 */

const ANIMAL_FIELDS = [
  { field: 'bigAnimals', type: 'big', label: 'နွား/ကျွဲ/မြင်း' },
  { field: 'smallAnimals', type: 'small', label: 'အသေးစား' },
  { field: 'poultry', type: 'poultry', label: 'ကြက်/ဘဲ' },
  { field: 'breedingAnimals', type: 'breeding', label: 'မျိုးပွား' }
];

const CATEGORY_SOURCES = [
  { type: 'big', label: 'နွား/ကျွဲ/မြင်း', model: BigAnimalCategory },
  { type: 'small', label: 'အသေးစား', model: SmallAnimalCategory },
  { type: 'poultry', label: 'ကြက်/ဘဲ', model: PoultryCategory },
  { type: 'breeding', label: 'မျိုးပွား', model: BreedingCategory }
];

const ANIMAL_WORDS = {
  big: ['နွား', 'ကျွဲ', 'မြင်း', 'cattle', 'cow', 'buffalo', 'horse', 'big'],
  small: ['ဆိတ်', 'သိုး', 'ဝက်', 'ခွေး', 'goat', 'sheep', 'pig', 'dog', 'small'],
  poultry: ['ကြက်', 'ဘဲ', 'ငုံး', 'chicken', 'duck', 'poultry'],
  breeding: ['မျိုးပွား', 'breeding']
};

// Small TTL cache for the mostly static location/category tables.
const cache = new Map();
const cached = async (key, ttlMs, loader) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await loader();
  cache.set(key, { at: Date.now(), value });
  return value;
};

const townshipMap = () =>
  cached('townships', 300000, async () => {
    const rows = await Township.find({}).select('tspCode tspName').lean();
    return Object.fromEntries(rows.map((row) => [row.tspCode, row.tspName]));
  });

const villageMap = () =>
  cached('villages', 300000, async () => {
    const rows = await Wardvillage.find({}).select('wvCode wvName tvgCode').lean();
    return Object.fromEntries(rows.map((row) => [row.wvCode, row]));
  });

const categoryMap = () =>
  cached('categories', 300000, async () => {
    const result = {};
    for (const source of CATEGORY_SOURCES) {
      const rows = await source.model.find({}).select('categoryId name').lean();
      result[source.type] = rows;
    }
    return result;
  });

const scopeMatch = (user) => ({ deletedAt: null, ...buildSurveyScope(user) });

const resolveLocationFilter = async ({ village, township } = {}) => {
  if (village) {
    const villages = await Wardvillage.find({ wvName: village }).select('wvCode').lean();
    if (villages.length) return { filter: { wvCode: { $in: villages.map((v) => v.wvCode) } }, label: village };
  }
  if (township) {
    const townships = await Township.find({ tspName: township }).select('tspCode').lean();
    if (townships.length) return { filter: { tspCode: { $in: townships.map((t) => t.tspCode) } }, label: township };
  }
  return { filter: {}, label: null };
};

const resolveAnimal = async (term) => {
  if (!term || typeof term !== 'string') return null;
  const lower = term.toLowerCase();
  const type = Object.keys(ANIMAL_WORDS).find((key) =>
    ANIMAL_WORDS[key].some((word) => lower.includes(word.toLowerCase()))
  );
  if (!type) return null;
  const categories = (await categoryMap())[type] ?? [];
  const words = ANIMAL_WORDS[type].filter((word) => lower.includes(word.toLowerCase()));
  const matched = categories.filter((category) =>
    words.some((word) => category.name.includes(word))
  );
  return {
    type,
    label: ANIMAL_FIELDS.find((f) => f.type === type)?.label ?? type,
    categoryIds: matched.map((category) => category.categoryId),
    categoryNames: matched.map((category) => category.name)
  };
};

const rowsProjection = (fields) => ({
  rows: {
    $concatArrays: fields.map(({ field, type }) => ({
      $map: {
        input: { $ifNull: [`$${field}`, []] },
        as: 'a',
        in: {
          type,
          categoryId: '$$a.categoryId',
          ageLimit: '$$a.ageLimit',
          sex: '$$a.sex',
          count: '$$a.count'
        }
      }
    }))
  }
});

const sumByType = {
  big: { $sum: { $cond: [{ $eq: ['$rows.type', 'big'] }, '$rows.count', 0] } },
  small: { $sum: { $cond: [{ $eq: ['$rows.type', 'small'] }, '$rows.count', 0] } },
  poultry: { $sum: { $cond: [{ $eq: ['$rows.type', 'poultry'] }, '$rows.count', 0] } },
  breeding: { $sum: { $cond: [{ $eq: ['$rows.type', 'breeding'] }, '$rows.count', 0] } }
};

/**
 * Aggregate animal rows.
 * groupBy: null | 'village' | 'township' | 'breed'
 */
const animalAggregate = async (user, { animal, village, township, groupBy = null, limit = 20 } = {}) => {
  const location = await resolveLocationFilter({ village, township });
  const resolved = await resolveAnimal(animal);
  const fields = resolved ? ANIMAL_FIELDS.filter((f) => f.type === resolved.type) : ANIMAL_FIELDS;
  const match = { ...scopeMatch(user), ...location.filter };

  const groupId =
    groupBy === 'village'
      ? { wvCode: '$wvCode' }
      : groupBy === 'township'
        ? { tspCode: '$tspCode' }
        : groupBy === 'breed'
          ? { type: '$rows.type', categoryId: '$rows.categoryId' }
          : null;

  const pipeline = [
    { $match: match },
    { $project: { wvCode: 1, tspCode: 1, ...rowsProjection(fields) } },
    { $unwind: '$rows' },
    ...(resolved && resolved.categoryIds.length
      ? [{ $match: { 'rows.categoryId': { $in: resolved.categoryIds } } }]
      : []),
    { $group: { _id: groupId, ...sumByType, total: { $sum: '$rows.count' } } },
    { $sort: { total: -1 } },
    { $limit: limit },
    { $project: { _id: 0, key: '$_id', big: 1, small: 1, poultry: 1, breeding: 1, total: 1 } }
  ];
  const rows = await Survey.aggregate(pipeline).allowDiskUse(true).exec();

  if (groupBy === 'village') {
    const names = await villageMap();
    return rows.map((row) => ({
      ...row,
      wvName: names[row.key?.wvCode]?.wvName ?? null
    }));
  }
  if (groupBy === 'township') {
    const names = await townshipMap();
    return rows.map((row) => ({
      ...row,
      tspName: names[row.key?.tspCode] ?? null
    }));
  }
  if (groupBy === 'breed') {
    const categories = await categoryMap();
    return rows.map((row) => {
      const list = categories[row.key?.type] ?? [];
      const category = list.find((c) => c.categoryId === row.key?.categoryId);
      return { ...row, type: row.key?.type, categoryId: row.key?.categoryId, categoryName: category?.name ?? null };
    });
  }
  return rows;
};

// ---------------------------------------------------------------- tool handlers

const getHouseholdCountByVillage = async (user, { village, township, limit = 50 } = {}) => {
  const location = await resolveLocationFilter({ village, township });
  const rows = await Survey.aggregate([
    { $match: { ...scopeMatch(user), ...location.filter } },
    { $group: { _id: '$wvCode', households: { $sum: 1 } } },
    { $sort: { households: -1 } },
    { $limit: Math.min(Number(limit) || 50, 100) },
    { $project: { _id: 0, wvCode: '$_id', households: 1 } }
  ]).exec();
  const names = await villageMap();
  return {
    scope: location.label ?? 'user scope',
    villages: rows.map((row) => ({
      wvCode: row.wvCode,
      wvName: names[row.wvCode]?.wvName ?? null,
      households: row.households
    }))
  };
};

const getVillageCountByTownship = async (user) => {
  const [townvgs, villages, townships] = await Promise.all([
    Townvg.find({}).select('tvgCode tspCode').lean(),
    Wardvillage.find({}).select('wvCode tvgCode').lean(),
    Township.find({}).select('tspCode tspName').lean()
  ]);
  const tspByTvg = Object.fromEntries(townvgs.map((t) => [t.tvgCode, t.tspCode]));
  const counts = {};
  villages.forEach((village) => {
    const tsp = tspByTvg[village.tvgCode];
    if (tsp) counts[tsp] = (counts[tsp] ?? 0) + 1;
  });
  const allowed = user?.tspCode ? townships.filter((t) => t.tspCode === user.tspCode) : townships;
  return {
    townships: allowed.map((t) => ({
      tspCode: t.tspCode,
      tspName: t.tspName,
      villages: counts[t.tspCode] ?? 0
    }))
  };
};

const getAnimalCountByVillage = (user, args = {}) =>
  animalAggregate(user, { ...args, groupBy: 'village' });

const getAnimalCountByTownship = (user, args = {}) =>
  animalAggregate(user, { ...args, groupBy: 'township' });

const getAnimalCountBySpecies = (user, args = {}) =>
  animalAggregate(user, { ...args, groupBy: null });

const getAnimalCountByBreed = async (user, args = {}) =>
  animalAggregate(user, { ...args, groupBy: 'breed', limit: 100 });

const getVillageWithHighestAnimalCount = async (user, { limit = 5 } = {}) =>
  animalAggregate(user, { groupBy: 'village', limit: Math.min(Number(limit) || 5, 20) });

const getVillageWithHighestPoultryCount = async (user, { limit = 5 } = {}) => {
  const rows = await animalAggregate(user, { animal: 'ကြက်', groupBy: 'village', limit: 100 });
  return rows
    .sort((a, b) => b.poultry - a.poultry)
    .slice(0, Math.min(Number(limit) || 5, 20))
    .map((row) => ({ ...row, poultry: row.poultry }));
};

const getAnimalBreedDetails = async (user, { group } = {}) => {
  const categories = await categoryMap();
  const counts = await animalAggregate(user, { groupBy: 'breed', limit: 200 });
  const countByKey = Object.fromEntries(
    counts.map((row) => [`${row.type}:${row.categoryId}`, row.total])
  );
  const types = group ? [group] : CATEGORY_SOURCES.map((source) => source.type);
  return {
    groups: types
      .filter((type) => categories[type])
      .map((type) => ({
        type,
        label: CATEGORY_SOURCES.find((source) => source.type === type)?.label ?? type,
        breeds: categories[type].map((category) => ({
          categoryId: category.categoryId,
          name: category.name,
          recordedAnimals: countByKey[`${type}:${category.categoryId}`] ?? 0
        }))
      }))
  };
};

const getLivestockStatistics = async (user, { township } = {}) => {
  const location = await resolveLocationFilter({ township });
  const match = { ...scopeMatch(user), ...location.filter };
  const [households, villageCodes, byType] = await Promise.all([
    Survey.countDocuments(match),
    Survey.distinct('wvCode', match),
    animalAggregate(user, { township, groupBy: null })
  ]);
  const totals = byType[0] ?? { big: 0, small: 0, poultry: 0, breeding: 0, total: 0 };
  return {
    scope: location.label ?? 'user scope',
    households,
    villagesWithRecords: villageCodes.length,
    animals: {
      big: totals.big,
      small: totals.small,
      poultry: totals.poultry,
      breeding: totals.breeding,
      total: totals.total
    },
    averageAnimalsPerHousehold: households ? Number((totals.total / households).toFixed(2)) : 0
  };
};

const handlers = {
  getHouseholdCountByVillage,
  getVillageCountByTownship,
  getAnimalCountByVillage,
  getAnimalCountByTownship,
  getAnimalCountBySpecies,
  getAnimalCountByBreed,
  getVillageWithHighestAnimalCount,
  getVillageWithHighestPoultryCount,
  getAnimalBreedDetails,
  getLivestockStatistics
};

const str = (description) => ({ type: Type.STRING, description });
const num = (description) => ({ type: Type.NUMBER, description });

const declarations = [
  {
    name: 'getHouseholdCountByVillage',
    description: 'Count interviewed households per village. Optional village or township name filter.',
    parameters: {
      type: Type.OBJECT,
      properties: { village: str('Village name'), township: str('Township name'), limit: num('Max rows, default 50') }
    }
  },
  {
    name: 'getVillageCountByTownship',
    description: 'List townships with the number of wards/villages under each.',
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: 'getAnimalCountByVillage',
    description: 'Animal counts grouped by village for one animal type or all. Optional animal, village or township.',
    parameters: {
      type: Type.OBJECT,
      properties: { animal: str('Animal term, e.g. နွား, ကြက်, goat'), village: str('Village name'), township: str('Township name') }
    }
  },
  {
    name: 'getAnimalCountByTownship',
    description: 'Animal counts grouped by township.',
    parameters: { type: Type.OBJECT, properties: { animal: str('Animal term') } }
  },
  {
    name: 'getAnimalCountBySpecies',
    description: 'Totals split by species group (big, small, poultry, breeding) for the user scope.',
    parameters: { type: Type.OBJECT, properties: { township: str('Township name') } }
  },
  {
    name: 'getAnimalCountByBreed',
    description: 'Animal counts grouped by registered breed/category name.',
    parameters: { type: Type.OBJECT, properties: { animal: str('Animal term') } }
  },
  {
    name: 'getVillageWithHighestAnimalCount',
    description: 'Rank villages by total animal count (highest first).',
    parameters: { type: Type.OBJECT, properties: { limit: num('How many villages, default 5') } }
  },
  {
    name: 'getVillageWithHighestPoultryCount',
    description: 'Rank villages by poultry (chicken/duck) count, highest first.',
    parameters: { type: Type.OBJECT, properties: { limit: num('How many villages, default 5') } }
  },
  {
    name: 'getAnimalBreedDetails',
    description: 'List the animal breeds/categories registered in the project with recorded counts.',
    parameters: { type: Type.OBJECT, properties: { group: { type: Type.STRING, enum: ['big', 'small', 'poultry', 'breeding'], description: 'Optional species group' } } }
  },
  {
    name: 'getLivestockStatistics',
    description: 'Overall statistics: households, villages with records, totals by species and average per household.',
    parameters: { type: Type.OBJECT, properties: { township: str('Township name') } }
  }
];

const executeTool = async (user, name, args = {}) => {
  const handler = handlers[name];
  if (!handler) return { error: `unknown tool: ${name}` };
  return handler(user, args);
};

module.exports = {
  declarations,
  executeTool,
  handlers,
  getHouseholdCountByVillage,
  getVillageCountByTownship,
  getAnimalCountByVillage,
  getAnimalCountByTownship,
  getAnimalCountBySpecies,
  getAnimalCountByBreed,
  getVillageWithHighestAnimalCount,
  getVillageWithHighestPoultryCount,
  getAnimalBreedDetails,
  getLivestockStatistics
};
