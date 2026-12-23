const { GoogleGenAI, Type } = require('@google/genai');
const mongoose = require('mongoose');

const ApiError = require('../utils/apiError');
const livestockTools = require('./livestockTools');
const assistantService = require('./assistantService');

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
 * Map raw Gemini SDK failures to API errors the frontend can understand.
 * The frontend falls back to the deterministic Burmese assistant on 503.
 */
const mapGeminiError = (error) => {
  if (error instanceof ApiError) return error;
  const text = error?.message ?? '';

  if (/User location is not supported|FAILED_PRECONDITION/i.test(text)) {
    return new ApiError(
      503,
      'Gemini API is not available from this location (regional restriction). Use a supported network or another provider.',
      'dependency_unavailable'
    );
  }
  if (/API key not valid|API_KEY_INVALID|invalid api key/i.test(text)) {
    return new ApiError(
      503,
      'GEMINI_API_KEY is invalid or expired',
      'dependency_unavailable'
    );
  }
  if (/RESOURCE_EXHAUSTED|\b429\b|quota/i.test(text)) {
    return new ApiError(
      429,
      'Gemini rate limit reached. Please try again in a moment.',
      'rate_limited'
    );
  }
  if (/timeout|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|fetch failed|network/i.test(text)) {
    return new ApiError(
      503,
      'Could not reach the Gemini API. Check the server network connection.',
      'dependency_unavailable'
    );
  }
  return error;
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
      throw mapGeminiError(error);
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

Data rules:
- For ANY question about project data (households, villages, animals, breeds, statistics, rankings, comparisons, averages), ALWAYS call the matching function first. Never invent, estimate or guess numbers.
- Exception: if the router hint below already contains a verified local database answer, treat its numbers as database facts and answer from them directly; do not replace them with different numbers.
- Pick the MOST SPECIFIC tool:
  - "ဘယ်ရွာက အများဆုံး" (which village has the most) → getVillageWithHighestAnimalCount; for chickens/ducks → getVillageWithHighestPoultryCount.
  - "အကျဉ်းချုပ် / စုစုပေါင်း" (summary or totals) → getLivestockStatistics.
  - "ဘယ်နှရွာ" village counts per township → getVillageCountByTownship.
  - "အိမ်ထောင်စု" per village → getHouseholdCountByVillage.
  - "မျိုးအမည် / အမျိုးအစားတွေ" breeds → getAnimalBreedDetails.
  - one village's animals or comparisons → getAnimalCountByVillage (or getAnimalCountByTownship for townships).
- If a function returns empty data, zero, or an "unresolved" place name, say clearly that the data is not available in the database (or ask which village/township the user means). Do not answer for a different place.
- Put numbers from tool results in the answer exactly as returned; you may round only when you say so.
- The user only sees data allowed by their role scope; do not mention scope codes, collection names, raw queries or internal tool names.

Conversation:
- Use the conversation history to resolve references like "အဲဒီရွာ", "အရင်ရွာ", "အဲဒါ", "that village". If the reference is unclear, ask a short clarifying question.
- Remember the place, animal and period discussed earlier in the session and reuse them for follow-up questions.

Language and style:
- Answer in the user's language (Burmese by default, English if they write English).
- Be concise but complete. Use short markdown lists or tables when comparing several values.
- You may explain general animal knowledge (for example the difference between cattle and buffalo) but clearly separate it from database facts, e.g. start with "အထွေထွေဗဟုသုတအနေနဲ့ —".
- If the question is not about this project, answer it briefly as a general assistant.`;

/**
 * Gemini expects the function response payload to be a JSON object; tool
 * results that are arrays (e.g. village rankings) are wrapped.
 */
const toFunctionResponse = (result) => {
  if (result && typeof result === 'object' && !Array.isArray(result)) return result;
  return { result };
};

/**
 * History arrives from the client as [{ role, text }]. Keep only valid turns,
 * merge consecutive same-role turns (Gemini requires alternating roles) and
 * cap the total so the prompt stays small.
 */
const normalizeHistory = (history) => {
  if (!Array.isArray(history)) return [];
  const turns = [];
  history
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .slice(-MAX_HISTORY_TURNS)
    .forEach((item) => {
      const role = item.role === 'assistant' || item.role === 'model' ? 'model' : 'user';
      const text = item.text.trim().slice(0, 2000);
      const last = turns[turns.length - 1];
      if (last && last.role === role) {
        last.parts[0].text += `\n\n${text}`;
      } else {
        turns.push({ role, parts: [{ text }] });
      }
    });
  while (turns.length && turns[0].role === 'model') turns.shift();
  return turns;
};

/** Questions that can be answered from the census database. */
const DATA_HINTS =
  /စာရင်း|ကျေးရွာ|ကျေးရွာအုပ်စု|မြို့နယ်|အိမ်ထောင်စု|ခန့်မှန်|အန္တရာယ်|ထူးဆန်း|အများဆုံး|အမြင့်ဆုံး|ပျမ်းမျှ|ဘယ်နှ|ဘယ်ရွာ|နှိုင်းယှဉ်|survey|village|township|household|animal|forecast|risk|anomaly|compare|average|how many|which/i;

const looksLikeDataQuestion = (message) =>
  DATA_HINTS.test(message) || Boolean(assistantService.detectAnimal(message));

/**
 * Calls the team's Gemini proxy (works from regions where the Gemini API is
 * blocked). The proxy is prompt-in / text-out, so verified database results
 * are injected into the prompt instead of using function calling.
 */
const proxyChat = async (message, history, dataContext) => {
  const base = String(process.env.GEMINI_PROXY_URL || '').replace(/\/$/, '');
  const endpoint = base.endsWith('/api/gemini-proxy') ? base : `${base}/api/gemini-proxy`;

  const historyText = (Array.isArray(history) ? history : [])
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .slice(-MAX_HISTORY_TURNS)
    .map((item) => `${item.role === 'assistant' ? 'Assistant' : 'User'}: ${item.text.trim()}`)
    .join('\n');

  const prompt = [
    'You are a helpful AI assistant for a livestock census system in Meiktila District, Myanmar.',
    'Rules:',
    '- Answer in the language of the user (Burmese by default, English if asked).',
    '- NEVER invent database numbers. If a verified database result is provided below, use it exactly and do not contradict it.',
    '- If the question is about census data and no verified result is provided, say the data could not be checked instead of guessing.',
    '- General knowledge questions (e.g. difference between cattle and buffalo) are welcome; clearly mark them as general knowledge.',
    '- Keep answers concise and use markdown lists/tables when helpful.',
    historyText ? `Conversation so far:\n${historyText}` : '',
    dataContext
      ? `Verified database result for the current question (JSON):\n${JSON.stringify(dataContext)}`
      : ''
  ]
    .filter(Boolean)
    .join('\n');

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        feature: 'livestock-census',
        customInstructions: prompt
      }),
      signal: AbortSignal.timeout(45000)
    });
  } catch (error) {
    throw new ApiError(
      503,
      `Gemini proxy unreachable: ${error.message}`,
      'dependency_unavailable'
    );
  }

  if (!response.ok) {
    throw new ApiError(503, `Gemini proxy error (${response.status})`, 'dependency_unavailable');
  }

  const body = await response.json();
  const reply = body?.reply ?? body?.data?.reply;
  if (!reply) {
    throw new ApiError(503, 'Gemini proxy returned no reply', 'dependency_unavailable');
  }

  return {
    reply,
    toolCalls: dataContext
      ? [{ name: 'localDatabaseQuery', args: { intent: dataContext.intent }, ok: true }]
      : [],
    provider: 'gemini-proxy'
  };
};

/**
 * Conversational assistant with database tool-calling and per-session history.
 * `history` is [{ role: 'user'|'assistant', text }] from the client.
 */
const chat = async (user, message, history = []) => {
  if (process.env.GEMINI_PROXY_URL) {
    let dataContext = null;
    if (looksLikeDataQuestion(message)) {
      try {
        const local = await assistantService.query(user, message);
        dataContext = {
          intent: local.intent,
          answer: local.answer,
          entities: local.entities,
          data: local.data
        };
      } catch {
        dataContext = null;
      }
    }
    return proxyChat(message, history, dataContext);
  }

  const ai = getClient();
  const contents = normalizeHistory(history);
  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.parts[0].text += `\n\n${message}`;
  } else {
    contents.push({ role: 'user', parts: [{ text: message }] });
  }
  const toolCalls = [];

  // Deterministic pre-router: the local parser classifies the question first so
  // the model gets a tool hint instead of guessing between similar tools.
  let routerHint = '';
  if (looksLikeDataQuestion(message) && mongoose.connection.readyState === 1) {
    try {
      const local = await assistantService.query(user, message);
      const animalType = local.entities?.animalType ?? null;
      const suggestedTool =
        local.intent === 'top'
          ? animalType === 'poultry'
            ? 'getVillageWithHighestPoultryCount'
            : 'getVillageWithHighestAnimalCount'
          : local.intent === 'count'
            ? 'getAnimalCountByVillage (one village/species) or getLivestockStatistics (overall summary)'
            : null;
      routerHint = [
        'Deterministic router hint for this question (trust it for tool choice):',
        `- detected intent: ${local.intent}`,
        `- detected animal group: ${animalType ?? 'none'}`,
        `- detected place: ${local.entities?.location?.name ?? 'none'}`,
        `- matching categories: ${(local.entities?.categories ?? []).join(', ') || 'none'}`,
        suggestedTool ? `- suggested tool: ${suggestedTool}` : '',
        `- local draft answer (verify with a tool call before using): ${local.answer}`
      ]
        .filter(Boolean)
        .join('\n');
    } catch {
      routerHint = '';
    }
  }

  const systemInstruction = [
    CHAT_SYSTEM_INSTRUCTION,
    `Current date: ${new Date().toISOString().slice(0, 10)}`,
    routerHint
  ]
    .filter(Boolean)
    .join('\n\n');

  for (let round = 0; round < MAX_CHAT_ROUNDS; round += 1) {
    let response;
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: {
          systemInstruction,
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
      throw mapGeminiError(error);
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
  mapGeminiError,
  normalizeHistory,
  recordDetectionHandler,
  recordDetectionDeclaration,
  listDetections,
  resetDetections,
  SYSTEM_INSTRUCTION,
  CHAT_SYSTEM_INSTRUCTION,
  MIN_CONFIDENCE,
  MODEL,
  proxyChat
};
