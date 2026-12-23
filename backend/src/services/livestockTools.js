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
const logger = require('../utils/logger');

/**
 * Read-only, scoped functions Gemini can call. Every function receives the
 * authenticated user and only queries data that user is allowed to see.
 * Gemini never gets a raw query interface - it can only call these handlers.
 */

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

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
  poultry: ['ကြက်', 'ဘဲ', 'ငုံး', 'ကြက်ဆင်', 'မန်ဒါလီ', 'chicken', 'duck', 'poultry'],
  breeding: ['မျိုးပွား', 'breeding']
};

// ------------------------------------------------------------ argument guards

const clampLimit = (value, fallback = DEFAULT_LIMIT, max = MAX_LIMIT) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(Math.trunc(number), 1), max);
};

const asText = (value, maxLength = 120) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
};

const asEnum = (value, allowed) => {
  const text = asText(value, 40);
  if (!text) return null;
  const lower = text.toLowerCase();
  return allowed.includes(lower) ? lower : null;
};

// ------------------------------------------------------- cached reference data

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

const tractMap = () =>
  cached('tracts', 300000, async () => {
    const rows = await Townvg.find({}).select('tvgCode tvgName tspCode').lean();
    return Object.fromEntries(rows.map((row) => [row.tvgCode, row]));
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

// -------------------------------------------------------------- name matching

/**
 * Match rows against a user supplied name or code. Exact name/code wins, then
 * prefix, then "contains" - so "ကျောင်း" still finds "ကျောင်းကုန်း".
 */
const matchByTerm = (rows, term, nameField, codeField) => {
  const needle = term.trim().toLowerCase();
  if (!needle) return [];

  const byCode = rows.filter(
    (row) => String(row[codeField] ?? '').toLowerCase() === needle
  );
  if (byCode.length) return byCode;

  const scored = rows
    .map((row) => {
      const name = String(row[nameField] ?? '').toLowerCase();
      if (!name) return null;
      if (name === needle) return { row, score: 3 };
      if (name.startsWith(needle)) return { row, score: 2 };
      if (name.includes(needle)) return { row, score: 1 };
      return null;
    })
    .filter(Boolean);
  if (!scored.length) return [];
  const best = Math.max(...scored.map((entry) => entry.score));
  return scored.filter((entry) => entry.score === best).map((entry) => entry.row);
};

const scopeMatch = (user) => ({ deletedAt: null, ...buildSurveyScope(user) });

/**
 * Turn a village/township name (or code) into a Survey filter.
 * Returns `unresolved` names so the model can tell the user instead of
 * silently answering for a different place.
 */
const resolveLocationFilter = async ({ village, township } = {}) => {
  const villageTerm = asText(village, 100);
  const townshipTerm = asText(township, 100);
  if (!villageTerm && !townshipTerm) {
    return { filter: {}, label: null, matches: null, unresolved: [] };
  }

  const [villages, townships, tracts] = await Promise.all([
    villageMap(),
    townshipMap(),
    tractMap()
  ]);

  let matchedVillages = [];
  let matchedTownships = [];
  const unresolved = [];

  if (townshipTerm) {
    matchedTownships = matchByTerm(
      Object.entries(townships).map(([tspCode, tspName]) => ({ tspCode, tspName })),
      townshipTerm,
      'tspName',
      'tspCode'
    );
    if (!matchedTownships.length) unresolved.push(`township:${townshipTerm}`);
  }

  if (villageTerm) {
    matchedVillages = matchByTerm(
      Object.values(villages),
      villageTerm,
      'wvName',
      'wvCode'
    );
    if (!matchedVillages.length) unresolved.push(`village:${villageTerm}`);
  }

  // Both supplied: keep villages that really belong to the matched township.
  if (matchedVillages.length && matchedTownships.length) {
    const tspCodes = new Set(matchedTownships.map((row) => row.tspCode));
    const inTownship = matchedVillages.filter((row) =>
      tspCodes.has(tracts[row.tvgCode]?.tspCode)
    );
    if (inTownship.length) matchedVillages = inTownship;
  }

  let filter = {};
  if (villageTerm) {
    filter = { wvCode: { $in: matchedVillages.map((row) => row.wvCode) } };
  } else if (townshipTerm) {
    filter = { tspCode: { $in: matchedTownships.map((row) => row.tspCode) } };
  }

  const matches = {
    villages: matchedVillages.slice(0, 10).map((row) => ({
      wvCode: row.wvCode,
      wvName: row.wvName
    })),
    townships: matchedTownships.slice(0, 10).map((row) => ({
      tspCode: row.tspCode,
      tspName: row.tspName
    }))
  };
  const label = matchedVillages.length
    ? matchedVillages.map((row) => row.wvName).join(', ')
    : matchedTownships.length
      ? matchedTownships.map((row) => row.tspName).join(', ')
      : villageTerm ?? townshipTerm;

  return { filter, label, matches, unresolved };
};

const resolveAnimal = async (term) => {
  const text = asText(term, 80);
  if (!text) return null;
  const lower = text.toLowerCase();
  const type = Object.keys(ANIMAL_WORDS).find((key) =>
    ANIMAL_WORDS[key].some((word) => lower.includes(word.toLowerCase()))
  );
  if (!type) return null;

  const categories = (await categoryMap())[type] ?? [];
  const words = ANIMAL_WORDS[type].filter((word) =>
    lower.includes(word.toLowerCase())
  );
  const matched = categories.filter((category) =>
    words.some((word) => category.name.toLowerCase().includes(word.toLowerCase()))
  );
  return {
    type,
    label: ANIMAL_FIELDS.find((field) => field.type === type)?.label ?? type,
    categoryIds: matched.map((category) => category.categoryId),
    categoryNames: matched.map((category) => category.name)
  };
};

// -------------------------------------------------------------- aggregation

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

const shareOf = (part, total) =>
  total ? Number(((Number(part || 0) / Number(total)) * 100).toFixed(1)) : 0;

/**
 * Aggregate animal rows.
 * groupBy: null | 'village' | 'township' | 'breed'
 * order:   'highest' (default) | 'lowest'
 */
const animalAggregate = async (
  user,
  { animal, village, township, groupBy = null, order = 'highest', limit = DEFAULT_LIMIT } = {}
) => {
  const location = await resolveLocationFilter({ village, township });
  const resolved = await resolveAnimal(animal);
  const fields = resolved
    ? ANIMAL_FIELDS.filter((field) => field.type === resolved.type)
    : ANIMAL_FIELDS;
  const match = { ...scopeMatch(user), ...location.filter };

  const groupId =
    groupBy === 'village'
      ? { wvCode: '$wvCode' }
      : groupBy === 'township'
        ? { tspCode: '$tspCode' }
        : groupBy === 'breed'
          ? { type: '$rows.type', categoryId: '$rows.categoryId' }
          : null;

  const direction = order === 'lowest' ? 1 : -1;
  const pipeline = [
    { $match: match },
    { $project: { wvCode: 1, tspCode: 1, ...rowsProjection(fields) } },
    { $unwind: '$rows' },
    ...(resolved && resolved.categoryIds.length
      ? [{ $match: { 'rows.categoryId': { $in: resolved.categoryIds } } }]
      : []),
    { $group: { _id: groupId, ...sumByType, total: { $sum: '$rows.count' } } },
    { $sort: { total: direction } },
    { $limit: clampLimit(limit) },
    {
      $project: {
        _id: 0,
        key: '$_id',
        big: 1,
        small: 1,
        poultry: 1,
        breeding: 1,
        total: 1
      }
    }
  ];
  const rows = await Survey.aggregate(pipeline).allowDiskUse(true).exec();

  if (groupBy === 'village') {
    const [names, tracts, townships] = await Promise.all([
      villageMap(),
      tractMap(),
      townshipMap()
    ]);
    return rows.map((row) => {
      const villageRow = names[row.key?.wvCode];
      return {
        ...row,
        wvCode: row.key?.wvCode ?? null,
        wvName: villageRow?.wvName ?? null,
        tspCode: tracts[villageRow?.tvgCode]?.tspCode ?? null,
        tspName: townships[tracts[villageRow?.tvgCode]?.tspCode] ?? null
      };
    });
  }
  if (groupBy === 'township') {
    const names = await townshipMap();
    return rows.map((row) => ({
      ...row,
      tspCode: row.key?.tspCode ?? null,
      tspName: names[row.key?.tspCode] ?? null
    }));
  }
  if (groupBy === 'breed') {
    const categories = await categoryMap();
    return rows.map((row) => {
      const list = categories[row.key?.type] ?? [];
      const category = list.find((entry) => entry.categoryId === row.key?.categoryId);
      return {
        ...row,
        type: row.key?.type,
        categoryId: row.key?.categoryId,
        categoryName: category?.name ?? null
      };
    });
  }
  return rows;
};

// ---------------------------------------------------------------- tool handlers

const getHouseholdCountByVillage = async (
  user,
  { village, township, limit = DEFAULT_LIMIT } = {}
) => {
  const location = await resolveLocationFilter({ village, township });
  const match = { ...scopeMatch(user), ...location.filter };
  const [rows, totalHouseholds] = await Promise.all([
    Survey.aggregate([
      { $match: match },
      { $group: { _id: '$wvCode', households: { $sum: 1 } } },
      { $sort: { households: -1 } },
      { $limit: clampLimit(limit) },
      { $project: { _id: 0, wvCode: '$_id', households: 1 } }
    ]).exec(),
    Survey.countDocuments(match)
  ]);
  const names = await villageMap();
  return {
    scope: location.label ?? 'user scope',
    unresolved: location.unresolved,
    totalHouseholds,
    villages: rows.map((row) => ({
      wvCode: row.wvCode,
      wvName: names[row.wvCode]?.wvName ?? null,
      households: row.households
    }))
  };
};

const getHouseholdCountByTownship = async (user, { limit = DEFAULT_LIMIT } = {}) => {
  const match = scopeMatch(user);
  const [rows, totalHouseholds] = await Promise.all([
    Survey.aggregate([
      { $match: match },
      { $group: { _id: '$tspCode', households: { $sum: 1 } } },
      { $sort: { households: -1 } },
      { $limit: clampLimit(limit) },
      { $project: { _id: 0, tspCode: '$_id', households: 1 } }
    ]).exec(),
    Survey.countDocuments(match)
  ]);
  const names = await townshipMap();
  return {
    totalHouseholds,
    townships: rows.map((row) => ({
      tspCode: row.tspCode,
      tspName: names[row.tspCode] ?? null,
      households: row.households
    }))
  };
};

const getVillageCountByTownship = async (user, { township } = {}) => {
  const [townvgs, villages, townships] = await Promise.all([
    Townvg.find({}).select('tvgCode tspCode').lean(),
    Wardvillage.find({}).select('wvCode tvgCode').lean(),
    Township.find({}).select('tspCode tspName').lean()
  ]);
  const tspByTvg = Object.fromEntries(townvgs.map((row) => [row.tvgCode, row.tspCode]));
  const counts = {};
  villages.forEach((village) => {
    const tsp = tspByTvg[village.tvgCode];
    if (tsp) counts[tsp] = (counts[tsp] ?? 0) + 1;
  });

  const term = asText(township, 100);
  let allowed = user?.tspCode
    ? townships.filter((row) => row.tspCode === user.tspCode)
    : townships;
  if (term) {
    allowed = matchByTerm(allowed, term, 'tspName', 'tspCode');
  }
  const rows = allowed.map((row) => ({
    tspCode: row.tspCode,
    tspName: row.tspName,
    villages: counts[row.tspCode] ?? 0
  }));
  return {
    townships: rows,
    totalVillages: rows.reduce((sum, row) => sum + row.villages, 0)
  };
};

const getAnimalCountByVillage = (user, args = {}) =>
  animalAggregate(user, { ...args, groupBy: 'village' });

const getAnimalCountByTownship = (user, args = {}) =>
  animalAggregate(user, { ...args, groupBy: 'township' });

const getAnimalCountBySpecies = async (user, { township, village } = {}) => {
  const location = await resolveLocationFilter({ village, township });
  const rows = await animalAggregate(user, { village, township, groupBy: null, limit: 1 });
  const totals = rows[0] ?? { big: 0, small: 0, poultry: 0, breeding: 0, total: 0 };
  return {
    scope: location.label ?? 'user scope',
    unresolved: location.unresolved,
    totals: {
      big: totals.big,
      small: totals.small,
      poultry: totals.poultry,
      breeding: totals.breeding,
      total: totals.total
    },
    shares: {
      big: shareOf(totals.big, totals.total),
      small: shareOf(totals.small, totals.total),
      poultry: shareOf(totals.poultry, totals.total),
      breeding: shareOf(totals.breeding, totals.total)
    }
  };
};

const getAnimalCountByBreed = async (user, args = {}) =>
  animalAggregate(user, { ...args, groupBy: 'breed', limit: 100 });

const getVillageWithHighestAnimalCount = async (
  user,
  { limit = 5, order = 'highest' } = {}
) =>
  animalAggregate(user, {
    groupBy: 'village',
    order: asEnum(order, ['highest', 'lowest']) ?? 'highest',
    limit: clampLimit(limit, 5, 20)
  });

const getVillageWithHighestPoultryCount = async (
  user,
  { limit = 5, order = 'highest' } = {}
) => {
  const rows = await animalAggregate(user, {
    groupBy: 'village',
    order: asEnum(order, ['highest', 'lowest']) ?? 'highest',
    limit: MAX_LIMIT
  });
  const direction = (asEnum(order, ['highest', 'lowest']) ?? 'highest') === 'lowest' ? 1 : -1;
  return rows
    .sort((a, b) => direction * (a.poultry - b.poultry))
    .slice(0, clampLimit(limit, 5, 20));
};

const compareVillagesByAnimalCount = async (user, { villageA, villageB, animal } = {}) => {
  const a = asText(villageA, 100);
  const b = asText(villageB, 100);
  if (!a || !b) return { error: 'villageA and villageB are required' };

  const side = async (village) => {
    const location = await resolveLocationFilter({ village });
    const rows = await animalAggregate(user, { village, animal, groupBy: null, limit: 1 });
    const totals = rows[0] ?? { big: 0, small: 0, poultry: 0, breeding: 0, total: 0 };
    return {
      requested: village,
      matched: location.matches?.villages.map((row) => row.wvName) ?? [],
      unresolved: location.unresolved,
      big: totals.big,
      small: totals.small,
      poultry: totals.poultry,
      breeding: totals.breeding,
      total: totals.total
    };
  };
  const [first, second] = await Promise.all([side(a), side(b)]);
  return {
    villageA: first,
    villageB: second,
    difference: second.total - first.total,
    higher:
      first.total === second.total
        ? null
        : first.total > second.total
          ? first.matched[0] ?? first.requested
          : second.matched[0] ?? second.requested
  };
};

const getAnimalBreedDetails = async (user, { group } = {}) => {
  const categories = await categoryMap();
  const counts = await animalAggregate(user, { groupBy: 'breed', limit: 200 });
  const countByKey = Object.fromEntries(
    counts.map((row) => [`${row.type}:${row.categoryId}`, row.total])
  );

  const requested = asText(group, 60);
  const resolved = requested ? await resolveAnimal(requested) : null;
  const types = resolved
    ? [resolved.type]
    : requested && categories[requested]
      ? [requested]
      : CATEGORY_SOURCES.map((source) => source.type);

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

const getLivestockStatistics = async (user, { township, village } = {}) => {
  const location = await resolveLocationFilter({ village, township });
  const match = { ...scopeMatch(user), ...location.filter };
  const [households, villageCodes, byType] = await Promise.all([
    Survey.countDocuments(match),
    Survey.distinct('wvCode', match),
    animalAggregate(user, { village, township, groupBy: null, limit: 1 })
  ]);
  const totals = byType[0] ?? { big: 0, small: 0, poultry: 0, breeding: 0, total: 0 };
  return {
    scope: location.label ?? 'user scope',
    unresolved: location.unresolved,
    households,
    villagesWithRecords: villageCodes.length,
    averageHouseholdsPerVillage: villageCodes.length
      ? Number((households / villageCodes.length).toFixed(2))
      : 0,
    animals: {
      big: totals.big,
      small: totals.small,
      poultry: totals.poultry,
      breeding: totals.breeding,
      total: totals.total
    },
    shares: {
      big: shareOf(totals.big, totals.total),
      small: shareOf(totals.small, totals.total),
      poultry: shareOf(totals.poultry, totals.total),
      breeding: shareOf(totals.breeding, totals.total)
    },
    averageAnimalsPerHousehold: households
      ? Number((totals.total / households).toFixed(2))
      : 0
  };
};

const handlers = {
  getHouseholdCountByVillage,
  getHouseholdCountByTownship,
  getVillageCountByTownship,
  getAnimalCountByVillage,
  getAnimalCountByTownship,
  getAnimalCountBySpecies,
  getAnimalCountByBreed,
  getVillageWithHighestAnimalCount,
  getVillageWithHighestPoultryCount,
  compareVillagesByAnimalCount,
  getAnimalBreedDetails,
  getLivestockStatistics
};

// ------------------------------------------------------------- Gemini schema

const str = (description) => ({ type: Type.STRING, description });
const num = (description) => ({ type: Type.NUMBER, description });
const orderParam = {
  type: Type.STRING,
  enum: ['highest', 'lowest'],
  description: 'Sort order, default highest'
};

const declarations = [
  {
    name: 'getHouseholdCountByVillage',
    description:
      'Count interviewed households per village, optionally filtered by village or township name. Returns the total too.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        village: str('Village name or code'),
        township: str('Township name or code'),
        limit: num('Max rows, default 50')
      }
    }
  },
  {
    name: 'getHouseholdCountByTownship',
    description: 'Count interviewed households per township.',
    parameters: {
      type: Type.OBJECT,
      properties: { limit: num('Max rows, default 50') }
    }
  },
  {
    name: 'getVillageCountByTownship',
    description: 'List townships with the number of wards/villages under each.',
    parameters: {
      type: Type.OBJECT,
      properties: { township: str('Optional township name or code') }
    }
  },
  {
    name: 'getAnimalCountByVillage',
    description:
      'Animal counts grouped by village for one animal type or all animals. Optional animal, village or township filter.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        animal: str('Animal term, e.g. နွား, ကျွဲ, ကြက်, goat'),
        village: str('Village name or code'),
        township: str('Township name or code')
      }
    }
  },
  {
    name: 'getAnimalCountByTownship',
    description: 'Animal counts grouped by township.',
    parameters: {
      type: Type.OBJECT,
      properties: { animal: str('Animal term') }
    }
  },
  {
    name: 'getAnimalCountBySpecies',
    description:
      'Totals and percentage shares split by species group (big, small, poultry, breeding) for the user scope.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        township: str('Township name or code'),
        village: str('Village name or code')
      }
    }
  },
  {
    name: 'getAnimalCountByBreed',
    description: 'Animal counts grouped by registered breed/category name.',
    parameters: {
      type: Type.OBJECT,
      properties: { animal: str('Animal term') }
    }
  },
  {
    name: 'getVillageWithHighestAnimalCount',
    description: 'Use when the user asks which village has the MOST (or fewest) animals overall ("တိရစ္ဆာန် အများဆုံး ရွာက ဘယ်ရွာလဲ"). Ranks villages by total animal count. Use order=lowest for the smallest.',
    parameters: {
      type: Type.OBJECT,
      properties: { limit: num('How many villages, default 5'), order: orderParam }
    }
  },
  {
    name: 'getVillageWithHighestPoultryCount',
    description:
      'Use when the user asks which village has the MOST (or fewest) chickens/ducks/poultry ("ကြက် အများဆုံး ရွာက ဘယ်ရွာလဲ"). Ranks villages by poultry (chicken/duck) count. Use order=lowest for the smallest.',
    parameters: {
      type: Type.OBJECT,
      properties: { limit: num('How many villages, default 5'), order: orderParam }
    }
  },
  {
    name: 'compareVillagesByAnimalCount',
    description:
      'Compare animal counts between two villages, optionally for one animal type.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        villageA: str('First village name'),
        villageB: str('Second village name'),
        animal: str('Optional animal term')
      },
      required: ['villageA', 'villageB']
    }
  },
  {
    name: 'getAnimalBreedDetails',
    description:
      'List the animal breeds/categories registered in the project with recorded counts. Group accepts big, small, poultry, breeding or an animal term like "ကြက်".',
    parameters: {
      type: Type.OBJECT,
      properties: { group: str('Optional species group or animal term') }
    }
  },
  {
    name: 'getLivestockStatistics',
    description:
      'Use for OVERALL summaries only ("အကျဉ်းချုပ်ပြပါ", "စုစုပေါင်း ဘယ်လောက်လဲ"): households, villages with records, animal totals by species, shares and averages per household. Do NOT use it for ranking questions such as "which village has the most...".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        township: str('Township name or code'),
        village: str('Village name or code')
      }
    }
  }
];

const executeTool = async (user, name, args = {}) => {
  if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(handlers, name)) {
    return { error: `unknown tool: ${String(name).slice(0, 60)}` };
  }
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return { error: 'invalid arguments' };
  }
  try {
    return await handlers[name](user, args);
  } catch (error) {
    logger.error('assistant tool failed', { tool: name, message: error?.message });
    return {
      error: 'tool_failed',
      message: 'Database query failed. Try a different question.'
    };
  }
};

module.exports = {
  declarations,
  executeTool,
  handlers,
  clampLimit,
  resolveLocationFilter,
  resolveAnimal,
  getHouseholdCountByVillage,
  getHouseholdCountByTownship,
  getVillageCountByTownship,
  getAnimalCountByVillage,
  getAnimalCountByTownship,
  getAnimalCountBySpecies,
  getAnimalCountByBreed,
  getVillageWithHighestAnimalCount,
  getVillageWithHighestPoultryCount,
  compareVillagesByAnimalCount,
  getAnimalBreedDetails,
  getLivestockStatistics
};
