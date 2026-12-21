/* Demo data generator: creates sample interviews + surveys so that the
 * analytics/assistant features have something to show during a demo.
 * IDs start at 900000 so they never collide with real data. Re-running deletes
 * and recreates only the demo range. */
require('dotenv').config();
const mongoose = require('mongoose');
const Redis = require('ioredis');
const Wardvillage = require('../src/models/Wardvillage');
const Townvg = require('../src/models/Townvg');
const InterviewInfo = require('../src/models/InterviewInfo');
const Survey = require('../src/models/Survey');

const BASE_ID = 900000;
const VILLAGE_COUNT = 40;

const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

const bigAnimal = () => ({
  categoryId: randomInt(1, 8),
  ageLimit: ['LessThanOne', 'Between1and3', 'Over3'][randomInt(0, 2)],
  sex: ['male', 'ca_male', 'female'][randomInt(0, 2)],
  count: randomInt(0, 8)
});
const smallAnimal = () => ({
  categoryId: randomInt(1, 5),
  ageLimit: ['Under2months', 'Between2and6months', 'Over6months'][randomInt(0, 2)],
  sex: ['male', 'ca_male', 'female'][randomInt(0, 2)],
  count: randomInt(0, 6)
});
const poultryRow = (max = 30) => ({
  categoryId: randomInt(1, 11),
  ageLimit: ['Young', 'Middle', 'Old'][randomInt(0, 2)],
  sex: ['male', 'female'][randomInt(0, 1)],
  count: randomInt(0, max)
});
const breedingRow = () => ({
  categoryId: randomInt(1, 6),
  sex: ['male', 'female'][randomInt(0, 1)],
  count: randomInt(0, 4)
});

const main = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const villages = await Wardvillage.find().sort({ wvCode: 1 }).lean();
  const step = Math.max(1, Math.floor(villages.length / VILLAGE_COUNT));
  const picked = villages.filter((_, i) => i % step === 0).slice(0, VILLAGE_COUNT);

  const townvgs = await Townvg.find({ tvgCode: { $in: picked.map((v) => v.tvgCode) } }).lean();
  const tspByTvg = Object.fromEntries(townvgs.map((t) => [t.tvgCode, t.tspCode]));

  await Survey.deleteMany({ surveyId: { $gte: BASE_ID } });
  await InterviewInfo.deleteMany({ interviewId: { $gte: BASE_ID } });

  const interviews = [];
  const surveys = [];
  let seq = 0;

  picked.forEach((village, vIndex) => {
    const surveyPerVillage = randomInt(1, 3);
    for (let s = 0; s < surveyPerVillage; s += 1) {
      seq += 1;
      const id = BASE_ID + seq;
      const tspCode = tspByTvg[village.tvgCode] || 'MMR010031';
      // A few deliberately abnormal villages for the anomaly demo.
      const isOutlier = vIndex % 10 === 0;
      const bigAnimals = Array.from({ length: randomInt(1, 3) }, bigAnimal);
      const smallAnimals = Array.from({ length: randomInt(0, 2) }, smallAnimal);
      const poultry = Array.from({ length: randomInt(1, 3) }, () => poultryRow(isOutlier ? 400 : 30));
      const breedingAnimals = Array.from({ length: randomInt(0, 2) }, breedingRow);

      interviews.push({
        interviewId: id,
        hName: `ဦးနမူနာ ${seq}`,
        hEdu: ['မူလတန်း', 'အလယ်တန်း', 'အထက်တန်း'][randomInt(0, 2)],
        hGender: ['အထီး', 'အမ'][randomInt(0, 1)],
        hPhone: `09${randomInt(100000000, 799999999)}`,
        hAge: randomInt(25, 75),
        ansDate: new Date(Date.now() - randomInt(0, 20) * 86400000),
        tspCode,
        tvgCode: village.tvgCode,
        wvCode: village.wvCode
      });

      surveys.push({
        surveyId: id,
        interviewId: null, // filled after interview insert
        status: s === 0 ? 'submitted' : ['submitted', 'draft'][randomInt(0, 1)],
        districtCode: 'MMR0100',
        tspCode,
        tvgCode: village.tvgCode,
        wvCode: village.wvCode,
        syncVersion: 1,
        bigAnimals,
        smallAnimals,
        poultry,
        breedingAnimals,
        hasBreeding: breedingAnimals.length > 0
      });
    }
  });

  const insertedInterviews = await InterviewInfo.insertMany(interviews);
  const interviewIdByNumber = Object.fromEntries(insertedInterviews.map((doc) => [doc.interviewId, doc._id]));
  surveys.forEach((survey) => {
    survey.interviewId = interviewIdByNumber[survey.surveyId];
  });
  await Survey.insertMany(surveys);

  const redis = new Redis(process.env.REDIS_URL);
  await redis.del('survey:id', 'interview:id');
  redis.disconnect();

  console.log(`demo data: villages ${picked.length}, interviews ${interviews.length}, surveys ${surveys.length}`);
  await mongoose.disconnect();
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
