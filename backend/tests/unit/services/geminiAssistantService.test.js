const mockGenerateContent = jest.fn();

jest.mock('@google/genai', () => ({
  Type: { OBJECT: 'OBJECT', STRING: 'STRING', NUMBER: 'NUMBER' },
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: { generateContent: mockGenerateContent }
  }))
}));

const ApiError = require('../../../src/utils/apiError');
const livestockTools = require('../../../src/services/livestockTools');
const {
  mapGeminiError,
  normalizeHistory,
  chat
} = require('../../../src/services/geminiAssistantService');

describe('mapGeminiError', () => {
  test('regional restriction becomes 503 dependency_unavailable', () => {
    const mapped = mapGeminiError(
      new Error('{"error":{"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}')
    );
    expect(mapped).toBeInstanceOf(ApiError);
    expect(mapped.statusCode).toBe(503);
    expect(mapped.code).toBe('dependency_unavailable');
    expect(mapped.message).toMatch(/location/i);
  });

  test('invalid API key becomes 503', () => {
    const mapped = mapGeminiError(new Error('API key not valid. Please pass a valid API key.'));
    expect(mapped).toBeInstanceOf(ApiError);
    expect(mapped.statusCode).toBe(503);
  });

  test('quota errors become 429 rate_limited', () => {
    const mapped = mapGeminiError(new Error('429 RESOURCE_EXHAUSTED: quota exceeded'));
    expect(mapped).toBeInstanceOf(ApiError);
    expect(mapped.statusCode).toBe(429);
    expect(mapped.code).toBe('rate_limited');
  });

  test('network failures become 503', () => {
    const mapped = mapGeminiError(new Error('fetch failed'));
    expect(mapped).toBeInstanceOf(ApiError);
    expect(mapped.statusCode).toBe(503);
  });

  test('unknown errors pass through unchanged', () => {
    const original = new Error('something else');
    expect(mapGeminiError(original)).toBe(original);
  });

  test('ApiError is returned as is', () => {
    const original = new ApiError(422, 'bad input', 'validation_error');
    expect(mapGeminiError(original)).toBe(original);
  });
});

describe('normalizeHistory', () => {
  test('ignores malformed entries and empty text', () => {
    expect(normalizeHistory(null)).toEqual([]);
    expect(
      normalizeHistory([null, { role: 'user' }, { role: 'user', text: '   ' }])
    ).toEqual([]);
  });

  test('maps assistant to model and merges consecutive same-role turns', () => {
    const turns = normalizeHistory([
      { role: 'user', text: 'first' },
      { role: 'user', text: 'second' },
      { role: 'assistant', text: 'answer' }
    ]);
    expect(turns).toHaveLength(2);
    expect(turns[0]).toEqual({ role: 'user', parts: [{ text: 'first\n\nsecond' }] });
    expect(turns[1]).toEqual({ role: 'model', parts: [{ text: 'answer' }] });
  });

  test('drops leading model turns so history starts with the user', () => {
    const turns = normalizeHistory([
      { role: 'assistant', text: 'stale greeting' },
      { role: 'user', text: 'question' }
    ]);
    expect(turns).toEqual([{ role: 'user', parts: [{ text: 'question' }] }]);
  });

  test('keeps only the last turns and caps text length', () => {
    const history = Array.from({ length: 30 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      text: `turn ${index}`
    }));
    const turns = normalizeHistory(history);
    expect(turns[turns.length - 1].parts[0].text).toContain('turn 29');

    const long = normalizeHistory([{ role: 'user', text: 'x'.repeat(5000) }]);
    expect(long[0].parts[0].text).toHaveLength(2000);
  });
});

describe('chat tool loop', () => {
  const user = { role: 'district', districtCode: 'MMR0100' };

  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'test-key';
    mockGenerateContent.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('executes a tool call and returns the final reply', async () => {
    const executeTool = jest
      .spyOn(livestockTools, 'executeTool')
      .mockResolvedValue({ households: 3 });

    const functionCall = {
      name: 'getLivestockStatistics',
      args: { township: 'ဝမ်းတွင်း' },
      id: 'call-1'
    };
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [functionCall],
        candidates: [{ content: { parts: [{ functionCall }] } }]
      })
      .mockResolvedValueOnce({
        functionCalls: [],
        text: 'အိမ်ထောင်စု ၃ စု ရှိပါတယ်။'
      });

    const result = await chat(user, 'အိမ်ထောင်စု ဘယ်နှစုရှိလဲ', []);

    expect(executeTool).toHaveBeenCalledWith(
      user,
      'getLivestockStatistics',
      { township: 'ဝမ်းတွင်း' }
    );
    expect(result.reply).toBe('အိမ်ထောင်စု ၃ စု ရှိပါတယ်။');
    expect(result.toolCalls).toEqual([
      { name: 'getLivestockStatistics', args: { township: 'ဝမ်းတွင်း' }, ok: true }
    ]);

    const secondCallContents = mockGenerateContent.mock.calls[1][0].contents;
    const functionResponse = secondCallContents[secondCallContents.length - 1]
      .parts[0].functionResponse;
    expect(functionResponse.name).toBe('getLivestockStatistics');
    expect(functionResponse.response).toEqual({ households: 3 });
  });

  test('marks failed tool calls and still lets the model explain', async () => {
    jest
      .spyOn(livestockTools, 'executeTool')
      .mockResolvedValue({ error: 'tool_failed' });

    const functionCall = { name: 'getAnimalCountByVillage', args: {}, id: 'call-2' };
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [functionCall],
        candidates: [{ content: { parts: [{ functionCall }] } }]
      })
      .mockResolvedValueOnce({
        functionCalls: [],
        text: 'ဒေတာ ရှာမရပါ။ မေးခွန်းကို ပြောင်းပြီး မေးပါ။'
      });

    const result = await chat(user, 'ကျေးရွာအုပ်စုက ဘယ်နှစုလဲ', []);
    expect(result.toolCalls[0].ok).toBe(false);
    expect(result.reply).toContain('ဒေတာ');
  });

  test('maps region restriction errors from the SDK', async () => {
    mockGenerateContent.mockRejectedValueOnce(
      new Error('User location is not supported for the API use.')
    );
    await expect(chat(user, 'မင်္ဂလာပါ', [])).rejects.toMatchObject({
      statusCode: 503,
      code: 'dependency_unavailable'
    });
  });
});
