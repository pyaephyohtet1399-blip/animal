const { GoogleGenAI, Type } = require('@google/genai');

const ApiError = require('../utils/apiError');
const livestockTools = require('./livestockTools');

const MODEL = 'gemini-2.5-flash';
const MAX_TOOL_ROUNDS = 3;
const MAX_CHAT_ROUNDS = 4;
const MAX_HISTORY_TURNS = 12;
const MIN_CONFIDENCE = 0.5;

/**
 * In-memory DB stub for recorded detections. Swap for a Mongoose model when the
 * detection collection is added; the handler contract stays the same.
 */
const recordedDetections = [];

const listDetections = () => [...recordedDetections];
const resetDetections = () => {
  recordedDetections.length = 0;
};

const SYSTEM_INSTRUCTION = `သင်သည် တိရစ္ဆာန်စာရင်း ကောက်ယူရေးစနစ်၏ လက်ထောက် AI ဖြစ်သည်။
အသုံးပြုသူက ဓာတ်ပုံမှ တွေ့ရှိသော တိရစ္ဆာန်များအကြောင်း ပြောလာလျှင် record_detection tool ဖြင့် မှတ်တမ်းတင်ပါ။

စည်းမျဉ်းများ:
- label နှင့် confidence ကို အသုံးပြုသူ ပြောသည့်အတိုင်း သာ ထည့်ပါ၊ မခန့်မှန်းပါနှင့်။
- confidence သည် 0.5 အောက် နည်းပါက သို့မဟုတ် label မရှင်းလင်းပါက tool မခေါ်ဘဲ အသုံးပြုသူကို ဓာတ်ပုံ ပြန်ရိုက်ရန် (retake) သို့မဟုတ် အတည်ပြုရန် မေးပါ။
- tool မှ recorded:false ပြန်လာပါက ထပ်မကြိုးစားဘဲ ဘာကြောင့် မှတ်တမ်းမတင်နိုင်သည်ကို အသုံးပြုသူအား ရှင်းပြပါ။
- အသုံးပြုသူ ပြောသော ဘာသာစကား (မြန်မာ/English) အတိုင်း ပြန်ဖြေပါ။ အဖြေကို တိုတိုရှင်းရှင်း ပေးပါ။`;

/** Gemini function declaration for one animal detection. */
const recordDetectionDeclaration = {
  name: 'record_detection',
  description:
    'Record one animal detection from a photo into the census database. Only call when the label is clear and confidence is at least 0.5.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      label: {
        type: Type.STRING,
        description: 'Animal label, e.g. cattle, buffalo, goat, sheep, pig, chicken, duck'
      },
      confidence: {
        type: Type.NUMBER,
        description: 'Detection confidence between 0 and 1'
      },
      zone: {
        type: Type.STRING,
        description: 'Optional zone or village code the detection belongs to'
      }
    },
    required: ['label', 'confidence']
  }
};

/**
 * Local handler executed when the model calls `record_detection`.
 * Enforces the confidence guardrail on the server too, not just in the prompt.
 */
const recordDetectionHandler = ({ label, confidence, zone } = {}) => {
  if (typeof label !== 'string' || !label.trim()) {
    return { recorded: false, reason: 'invalid_label', action: 'ask_user' };
  }
  if (
    typeof confidence !== 'number' ||
    Number.isNaN(confidence) ||
    confidence < 0 ||
    confidence > 1
  ) {
    return { recorded: false, reason: 'invalid_confidence', action: 'ask_user' };
  }
  if (confidence < MIN_CONFIDENCE) {
    return {
      recorded: false,
      reason: 'low_confidence',
      action: 'ask_retake',
      message: 'Confidence is too low - ask the user to retake or verify the photo.'
    };
  }

  const detection = {
    label: label.trim().toLowerCase(),
    confidence,
    zone: typeof zone === 'string' && zone.trim() ? zone.trim() : null,
    recordedAt: new Date().toISOString()
  };
  recordedDetections.push(detection);
  return { recorded: true, detection, total: recordedDetections.length };
};

const getClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new ApiError(
      503,
      'GEMINI_API_KEY is not configured',
      'dependency_unavailable'
    );
  }
  return new GoogleGenAI({ apiKey });
};

/**
 * Runs a Gemini function-calling loop:
 * user message -> model -> record_detection -> local handler -> model -> reply.
 */
const detect = async (message) => {
  const ai = getClient();
  const contents = [{ role: 'user', parts: [{ text: message }] }];
  const recorded = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    let response;
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          tools: [{ functionDeclarations: [recordDetectionDeclaration] }]
        }
      });
    } catch (error) {
      const message = error?.message ?? '';
      if (/User location is not supported|FAILED_PRECONDITION/i.test(message)) {
        throw new ApiError(
          503,
          'Gemini API is not available from this location (regional restriction). Use a supported network or another provider.',
          'dependency_unavailable'
        );
      }
      throw error;
    }

    const functionCalls = response.functionCalls ?? [];
    if (!functionCalls.length) {
      return { reply: response.text ?? '', recorded };
    }

    // Echo the model's original parts so thoughtSignature (required for
    // function calling on Gemini 2.5+) is preserved.
    const modelParts =
      response.candidates?.[0]?.content?.parts ??
      functionCalls.map((call) => ({ functionCall: call }));
    contents.push({ role: 'model', parts: modelParts });

    const functionResponses = functionCalls.map((call) => {
      const result =
        call.name === 'record_detection'
          ? recordDetectionHandler(call.args ?? {})
          : { recorded: false, reason: 'unknown_function' };
      if (result.recorded) recorded.push(result.detection);
      return {
        functionResponse: {
          name: call.name,
          id: call.id,
          response: result
        }
      };
    });
    contents.push({ role: 'user', parts: functionResponses });
  }

  return {
    reply:
      'အတည်ပြုမှု အလွန်များနေပါသဖြင့် ဓာတ်ပုံကို ပြန်ရိုက်ပြီး ထပ်စမ်းပါ။',
    recorded
  };
};

const CHAT_SYSTEM_INSTRUCTION = `You are the AI assistant of a livestock census system in Meiktila District, Myanmar.

Rules:
- For ANY question about project data (households, villages, animals, breeds, statistics, rankings), ALWAYS call the matching function first. Never invent or guess numbers.
- If a function returns empty data or zero, say clearly that the data is not available in the database.
- Use the conversation history to resolve references like "အဲဒီရွာ", "အရင်ရွာ", "that village", "အဲဒါ".
- You may explain general animal knowledge (for example the difference between cattle and buffalo), but clearly separate it from database facts, e.g. start with "အထွေထွေဗဟုသုတအနေနဲ့ —".
- Answer in the user's language (Burmese by default, English if asked).
- Keep answers concise and well structured; short markdown lists or tables are welcome.
- Do not expose raw queries, collection names or internal tool names to the user.`;

/**
 * Gemini expects the function response payload to be a JSON object; tool
 * results that are arrays (e.g. village rankings) are wrapped.
 */
const toFunctionResponse = (result) => {
  if (result && typeof result === 'object' && !Array.isArray(result)) return result;
  return { result };
};

const normalizeHistory = (history) => {
  if (!Array.isArray(history)) return [];
  return history
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .slice(-MAX_HISTORY_TURNS)
    .map((item) => ({
      role: item.role === 'assistant' || item.role === 'model' ? 'model' : 'user',
      parts: [{ text: item.text.trim().slice(0, 2000) }]
    }));
};

/**
 * Conversational assistant with database tool-calling and per-session history.
 * `history` is [{ role: 'user'|'assistant', text }] from the client.
 */
const chat = async (user, message, history = []) => {
  const ai = getClient();
  const contents = [
    ...normalizeHistory(history),
    { role: 'user', parts: [{ text: message }] }
  ];
  const toolCalls = [];

  for (let round = 0; round < MAX_CHAT_ROUNDS; round += 1) {
    let response;
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: {
          systemInstruction: CHAT_SYSTEM_INSTRUCTION,
          tools: [
            {
              functionDeclarations: [
                ...livestockTools.declarations,
                recordDetectionDeclaration
              ]
            }
          ]
        }
      });
    } catch (error) {
      const text = error?.message ?? '';
      if (/User location is not supported|FAILED_PRECONDITION/i.test(text)) {
        throw new ApiError(
          503,
          'Gemini API is not available from this location (regional restriction). Use a supported network or another provider.',
          'dependency_unavailable'
        );
      }
      throw error;
    }

    const functionCalls = response.functionCalls ?? [];
    if (!functionCalls.length) {
      return { reply: response.text ?? '', toolCalls };
    }

    const modelParts =
      response.candidates?.[0]?.content?.parts ??
      functionCalls.map((call) => ({ functionCall: call }));
    contents.push({ role: 'model', parts: modelParts });

    const functionResponses = [];
    for (const call of functionCalls) {
      const args = call.args ?? {};
      const result =
        call.name === 'record_detection'
          ? recordDetectionHandler(args)
          : await livestockTools.executeTool(user, call.name, args);
      toolCalls.push({ name: call.name, args, ok: !result?.error });
      functionResponses.push({
        functionResponse: {
          name: call.name,
          id: call.id,
          response: toFunctionResponse(result)
        }
      });
    }
    contents.push({ role: 'user', parts: functionResponses });
  }

  return {
    reply:
      'မေးခွန်းကို ဆက်လက်စီမံနေစဉ် အကြိမ်အရေအတွက် ကျော်လွန်သွားပါသည်။ မေးခွန်းကို အနည်းငယ် ရှင်းရှင်းလင်းလင်း ပြန်မေးပေးပါ။',
    toolCalls
  };
};

module.exports = {
  detect,
  chat,
  recordDetectionHandler,
  recordDetectionDeclaration,
  listDetections,
  resetDetections,
  SYSTEM_INSTRUCTION,
  CHAT_SYSTEM_INSTRUCTION,
  MIN_CONFIDENCE,
  MODEL
};
