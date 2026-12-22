"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { apiErrorMessage } from "@/services/api/api-error";
import {
  useAskAssistantMutation,
  useAskLocalAssistantMutation,
} from "@/services/api/censusApi";
import type { AssistantChatTurn } from "@/types/analytics";

export interface ChatMessage extends AssistantChatTurn {
  id: number;
  isError?: boolean;
  isFallback?: boolean;
}

const WELCOME_TEXT =
  "မင်္ဂလာပါ။ စာရင်းဒေတာအကြောင်း မြန်မာလို မေးနိုင်ပါတယ်။ ဥပမာ — “ကြက်အကောင်ရေ အများဆုံး ရွာက ဘယ်ရွာလဲ”";

const MAX_HISTORY_TURNS = 20;
const MAX_SAVED_MESSAGES = 60;

const isChatMessage = (value: unknown): value is ChatMessage => {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<ChatMessage>;
  return (
    typeof message.id === "number" &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.text === "string"
  );
};

const welcome = (): ChatMessage => ({
  id: 0,
  role: "assistant",
  text: WELCOME_TEXT,
});

/**
 * Shared ChatGPT-style chat state: history, sending, clear, persistence and a
 * graceful fallback to the deterministic Burmese assistant when Gemini is
 * unavailable.
 *
 * Pass a distinct `storageKey` per chat surface so the floating widget and the
 * analytics card keep separate conversations.
 */
export function useAssistantChat({ storageKey }: { storageKey?: string } = {}) {
  const [ask, { error: geminiError }] = useAskAssistantMutation();
  const [askLocal] = useAskLocalAssistantMutation();
  const [messages, setMessages] = useState<ChatMessage[]>([welcome()]);
  const [isSending, setIsSending] = useState(false);
  const [storageReady, setStorageReady] = useState(!storageKey);
  const nextId = useRef(1);
  const sendingRef = useRef(false);

  // Restore the previous conversation of this chat surface once on mount.
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      const saved = raw ? (JSON.parse(raw) as unknown) : null;
      if (Array.isArray(saved) && saved.length && saved.every(isChatMessage)) {
        setMessages(saved);
        nextId.current = saved.reduce((max, message) => Math.max(max, message.id), 0) + 1;
      }
    } catch {
      // Corrupt or unavailable storage: start a fresh conversation.
    }
    setStorageReady(true);
  }, [storageKey]);

  // Persist after hydration so the welcome message never overwrites history.
  useEffect(() => {
    if (!storageKey || !storageReady) return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify(messages.slice(-MAX_SAVED_MESSAGES)),
      );
    } catch {
      // Storage full or disabled: chat still works without persistence.
    }
  }, [messages, storageKey, storageReady]);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sendingRef.current) return;
      sendingRef.current = true;

      const history: AssistantChatTurn[] = messages
        .filter(
          (message) =>
            message.id !== 0 && !message.isError && message.text.trim().length > 0,
        )
        .slice(-MAX_HISTORY_TURNS)
        .map((message) => ({ role: message.role, text: message.text }));

      setMessages((prev) => [
        ...prev,
        { id: nextId.current++, role: "user", text: trimmed },
      ]);
      setIsSending(true);

      try {
        const data = await ask({ message: trimmed, history }).unwrap();
        setMessages((prev) => [
          ...prev,
          {
            id: nextId.current++,
            role: "assistant",
            text: data.reply || "ဖြေချက် မရလာပါ။ ထပ်မေးကြည့်ပါ။",
          },
        ]);
      } catch (geminiFailure) {
        // Gemini can be unavailable (regional restriction, rate limit, no key):
        // fall back to the deterministic Burmese assistant so chat keeps working.
        try {
          const local = await askLocal(trimmed).unwrap();
          setMessages((prev) => [
            ...prev,
            {
              id: nextId.current++,
              role: "assistant",
              text: local.answer,
              isFallback: true,
            },
          ]);
        } catch {
          setMessages((prev) => [
            ...prev,
            {
              id: nextId.current++,
              role: "assistant",
              text: `ဖြေပေးနိုင်ခြင်း မရှိပါ။ မေးခွန်းကို ပြောင်းပြီး ထပ်ကြိုးစားပါ။ (${apiErrorMessage(
                geminiFailure,
              )})`,
              isError: true,
            },
          ]);
        }
      } finally {
        sendingRef.current = false;
        setIsSending(false);
      }
    },
    [ask, askLocal, messages],
  );

  const clear = useCallback(() => {
    setMessages([welcome()]);
    nextId.current = 1;
    if (storageKey) {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // Ignore storage failures.
      }
    }
  }, [storageKey]);

  return { messages, send, clear, isLoading: isSending, error: geminiError };
}
