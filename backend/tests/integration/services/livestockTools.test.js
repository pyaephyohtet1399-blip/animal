const mongoose = require('mongoose');

const Survey = require('../../../src/models/Survey');
const Township = require('../../../src/models/Township');
const Townvg = require('../../../src/models/Townvg');
const Wardvillage = require('../../../src/models/Wardvillage');
const BigAnimalCategory = require('../../../src/models/BigAnimalCategory');
const PoultryCategory = require('../../../src/models/PoultryCategory');
const tools = require('../../../src/services/livestockTools');
const { setupTestApp, teardownTestApp } = require('../../helpers/testApp');

const DISTRICT = { role: 'district', districtCode: 'MMR0100' };
const TSP_A = 'MMR010031';
const TSP_B = 'MMR010028';
const WV_A = '194657';
const WV_B = '194660';
const WV_C = '194700';

const survey = (overrides) => ({
  interviewId: new mongoose.Types.ObjectId(),
  status: 'submitted',
  districtCode: 'MMR0100',
  deletedAt: null,
  ...overrides
});

beforeAll(async () => {
  await setupTestApp();

  await Township.insertMany([
    { tspCode: TSP_A, tspName: 'ဝမ်းတွင်း', districtCode: 'MMR0100' },
    { tspCode: TSP_B, tspName: 'မိတ္ထီလာ', districtCode: 'MMR0100' }
  ]);
  await Townvg.insertMany([
    { tvgCode: 'MMR010031047', tvgName: 'ကျောင်းကုန်း', tspCode: TSP_A },
    { tvgCode: 'MMR010028047', tvgName: 'မြို့သစ်', tspCode: TSP_B }
  ]);
  await Wardvillage.insertMany([
    { wvCode: WV_A, wvName: 'ကျောင်းကုန်း', tvgCode: 'MMR010031047' },
    { wvCode: WV_B, wvName: 'ရွာသစ်', tvgCode: 'MMR010031047' },
    { wvCode: WV_C, wvName: 'မြောက်ရွာ', tvgCode: 'MMR010028047' }
  ]);
  await BigAnimalCategory.insertMany([
    { categoryId: 1, name: 'ဒေသနွား' },
    { categoryId: 2, name: 'ဒေသကျွဲ' }
  ]);
  await PoultryCategory.insertMany([
    { categoryId: 1, name: 'ဥစားကြက်' },
    { categoryId: 2, name: 'ဥစားဘဲ' }
  ]);

  await Survey.insertMany([
    survey({
      surveyId: 1,
      tspCode: TSP_A,
      tvgCode: 'MMR010031047',
      wvCode: WV_A,
      bigAnimals: [{ categoryId: 1, ageLimit: 'LessThanOne', sex: 'male', count: 2 }],
      poultry: [{ categoryId: 1, ageLimit: 'Old', sex: 'female', count: 10 }]
    }),
    survey({
      surveyId: 2,
      tspCode: TSP_A,
      tvgCode: 'MMR010031047',
      wvCode: WV_A,
      bigAnimals: [{ categoryId: 1, ageLimit: 'Over3', sex: 'female', count: 3 }]
    }),
    survey({
      surveyId: 3,
      tspCode: TSP_A,
      tvgCode: 'MMR010031047',
      wvCode: WV_B,
      bigAnimals: [{ categoryId: 2, ageLimit: 'Over3', sex: 'female', count: 4 }],
      poultry: [{ categoryId: 2, ageLimit: 'Old', sex: 'female', count: 6 }]
    }),
    survey({
      surveyId: 4,
      tspCode: TSP_B,
      tvgCode: 'MMR010028047',
      wvCode: WV_C,
      bigAnimals: [{ categoryId: 1, ageLimit: 'Over3', sex: 'male', count: 100 }]
    }),
    survey({
      surveyId: 5,
      tspCode: TSP_A,
      tvgCode: 'MMR010031047',
      wvCode: WV_A,
      deletedAt: new Date('2026-04-01'),
      bigAnimals: [{ categoryId: 1, ageLimit: 'Over3', sex: 'male', count: 999 }]
    })
  ]);
});

afterAll(async () => {
  await teardownTestApp();
});

describe('location resolution', () => {
  test('matches a partial village name and counts households', async () => {
    const result = await tools.getHouseholdCountByVillage(DISTRICT, {
      village: 'ကျောင်း'
    });
    expect(result.unresolved).toEqual([]);
    expect(result.totalHouseholds).toBe(2);
    expect(result.villages[0]).toMatchObject({
      wvCode: WV_A,
      wvName: 'ကျောင်းကုန်း',
      households: 2
    });
  });

  test('filters by township name', async () => {
    const result = await tools.getHouseholdCountByVillage(DISTRICT, {
      township: 'ဝမ်း'
    });
    expect(result.totalHouseholds).toBe(3);
    expect(result.villages.map((row) => row.wvCode).sort()).toEqual([WV_A, WV_B]);
  });

  test('reports unresolved place names instead of silently widening the scope', async () => {
    const result = await tools.getHouseholdCountByVillage(DISTRICT, {
      village: 'မရှိတဲ့ရွာ'
    });
    expect(result.unresolved).toEqual(['village:မရှိတဲ့ရွာ']);
    expect(result.totalHouseholds).toBe(0);
    expect(result.villages).toEqual([]);
  });
});

describe('animal aggregation', () => {
  test('counts one animal category across villages', async () => {
    const rows = await tools.getAnimalCountByVillage(DISTRICT, { animal: 'နွား' });
    const byVillage = Object.fromEntries(rows.map((row) => [row.wvCode, row]));
    expect(byVillage[WV_A].total).toBe(5);
    // WV_B only has buffalo (category 2), so cattle excludes it.
    expect(byVillage[WV_B]).toBeUndefined();
    expect(byVillage[WV_A].wvName).toBe('ကျောင်းကုန်း');
    expect(byVillage[WV_A].tspName).toBe('ဝမ်းတွင်း');
  });

  test('returns species totals with percentage shares', async () => {
    const result = await tools.getAnimalCountBySpecies(DISTRICT, {
      township: 'ဝမ်းတွင်း'
    });
    expect(result.totals).toEqual({ big: 9, small: 0, poultry: 16, breeding: 0, total: 25 });
    expect(result.shares.poultry).toBe(64);
    expect(result.shares.big).toBe(36);
  });

  test('ranks villages highest and lowest', async () => {
    const highest = await tools.getVillageWithHighestAnimalCount(DISTRICT, { limit: 1 });
    expect(highest[0].wvCode).toBe(WV_C);

    const lowest = await tools.getVillageWithHighestAnimalCount(DISTRICT, {
      limit: 1,
      order: 'lowest'
    });
    expect(lowest[0].wvCode).toBe(WV_B);
  });

  test('compares two villages', async () => {
    const result = await tools.compareVillagesByAnimalCount(DISTRICT, {
      villageA: 'ကျောင်း',
      villageB: 'ရွာသစ်'
    });
    expect(result.villageA.total).toBe(15);
    expect(result.villageB.total).toBe(10);
    expect(result.difference).toBe(-5);
    expect(result.higher).toBe('ကျောင်းကုန်း');
  });
});

describe('breed details and statistics', () => {
  test('lists breeds for an animal term with recorded counts', async () => {
    const result = await tools.getAnimalBreedDetails(DISTRICT, { group: 'ကြက်' });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].type).toBe('poultry');
    const byName = Object.fromEntries(
      result.groups[0].breeds.map((breed) => [breed.name, breed.recordedAnimals])
    );
    expect(byName['ဥစားကြက်']).toBe(10);
    expect(byName['ဥစားဘဲ']).toBe(6);
  });

  test('summarises livestock statistics for a scope', async () => {
    const result = await tools.getLivestockStatistics(DISTRICT);
    expect(result.households).toBe(4);
    expect(result.villagesWithRecords).toBe(3);
    expect(result.animals).toEqual({
      big: 109,
      small: 0,
      poultry: 16,
      breeding: 0,
      total: 125
    });
    expect(result.averageAnimalsPerHousehold).toBe(31.25);
  });
});

describe('access scope', () => {
  test('township user only sees their own township', async () => {
    const townshipUser = { role: 'township', tspCode: TSP_A };
    const result = await tools.getHouseholdCountByVillage(townshipUser);
    expect(result.totalHouseholds).toBe(3);
    expect(result.villages.every((row) => [WV_A, WV_B].includes(row.wvCode))).toBe(true);
  });
});

describe('executeTool guards', () => {
  test('rejects unknown tools', async () => {
    const result = await tools.executeTool(DISTRICT, 'dropDatabase', {});
    expect(result.error).toMatch(/unknown tool/);
  });

  test('rejects non-object arguments', async () => {
    const result = await tools.executeTool(DISTRICT, 'getHouseholdCountByVillage', 'oops');
    expect(result.error).toBe('invalid arguments');
  });
});
