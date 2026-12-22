/* eslint-disable no-console */
/* Exercises the record_detection handler (the local side of Gemini
 * function-calling) without calling the model.
 * Run: npm run test:assistant */
const {
  recordDetectionHandler,
  listDetections,
  resetDetections,
  MIN_CONFIDENCE
} = require('../src/services/geminiAssistantService');

resetDetections();

const mockPayload = [
  { label: 'cattle', confidence: 0.92, zone: '194578' },
  { label: 'goat', confidence: 0.32 }, // low confidence -> retake
  { label: '', confidence: 1.2 }, // invalid label + confidence
  { label: 'chicken', confidence: 0.71 }
];

const results = mockPayload.map((payload) => ({
  payload,
  result: recordDetectionHandler(payload)
}));
results.forEach(({ payload, result }) =>
  console.log(JSON.stringify(payload), '=>', JSON.stringify(result))
);
console.log('stored:', JSON.stringify(listDetections()));

const stored = listDetections();
const low = results[1].result;
const invalid = results[2].result;
const validStored =
  results[0].result.recorded &&
  results[3].result.recorded &&
  stored.length === 2;
const guardrails =
  !low.recorded &&
  low.reason === 'low_confidence' &&
  low.action === 'ask_retake' &&
  !invalid.recorded;

if (!validStored || !guardrails) {
  console.error('FAILED: guardrail or storage behaviour is wrong');
  process.exit(1);
}
console.log(
  `OK: ${stored.length} detections stored; confidence below ${MIN_CONFIDENCE} rejected with a retake prompt.`
);
