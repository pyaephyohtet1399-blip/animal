"use client";

import { useCallback, useRef, useState } from "react";

import {
  useAskAssistantMutation,
  useAskLocalAssistantMutation,
} from "@/services/api/censusApi";
import type { AssistantChatTurn } from "@/types/analytics";

export interface ChatMessage extends AssistantChatTurn {
  id: number;
  isError?: boolean;
}

const WELCOME_TEXT =
  "မင်္ဂလာပါ။ စာရင်းဒေတာအကြောင်း မြန်မာလို မေးနိုင်ပါတယ်။ ဥပမာ — “ကြက်အကောင်ရေ အများဆုံး ရွာက ဘယ်ရွာလဲ”";

/**
 * Shared ChatGPT-style chat state: history, sending, clear and a graceful
 * fallback to the deterministic Burmese assistant when Gemini is unavailable.
 */
export function useAssistantChat() {
  const [ask, { isLoading, error }] = useAskAssistantMutation();
  const [askLocal] = useAskLocalAssistantMutation();
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 0, role: "assistant", text: WELCOME_TEXT },
  ]);
  const nextId = useRef(1);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isLoading) return;

      const history: AssistantChatTurn[] = messages
        .filter((message) => message.id !== 0)
        .map((message) => ({ role: message.role, text: message.text }));

      setMessages((prev) => [
        ...prev,
        { id: nextId.current++, role: "user", text: trimmed },
      ]);

      try {
        const data = await ask({ message: trimmed, history }).unwrap();
        setMessages((prev) => [
          ...prev,
          { id: nextId.current++, role: "assistant", text: data.reply },
        ]);
      } catch {
        // Gemini can be unavailable (regional restriction, rate limit): fall
        // back to the deterministic Burmese assistant so the chat keeps working.
        try {
          const local = await askLocal(trimmed).unwrap();
          setMessages((prev) => [
            ...prev,
            { id: nextId.current++, role: "assistant", text: local.answer },
          ]);
        } catch {
          setMessages((prev) => [
            ...prev,
            {
              id: nextId.current++,
              role: "assistant",
              text: "ဖြေပေးနိုင်ခြင်း မရှိပါ။ မေးခွန်းကို ပြောင်းပြီး ထပ်ကြိုးစားပါ။",
              isError: true,
            },
          ]);
        }
      }
    },
    [ask, askLocal, isLoading, messages],
  );

  const clear = useCallback(() => {
    setMessages([{ id: 0, role: "assistant", text: WELCOME_TEXT }]);
    nextId.current = 1;
  }, []);

  return { messages, send, clear, isLoading, error };
}
