"use client";

import { useRef, useState, type FormEvent } from "react";
import { Bot, SendHorizontal, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { apiErrorMessage } from "@/services/api/api-error";
import { useAskAssistantMutation } from "@/services/api/censusApi";

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
}

const SUGGESTIONS = [
  "နွား ဘယ်နှကောင်ရှိလဲ",
  "ထူးဆန်းတဲ့ စာရင်း ရှိလား",
  "အန္တရာယ်မြင့်တဲ့ ကျေးရွာတွေ ပြပါ",
];

export function AssistantChat() {
  const [ask, { isLoading, error }] = useAskAssistantMutation();
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 0,
      role: "assistant",
      text: "မင်္ဂလာပါ။ စာရင်းဒေတာအကြောင်း မြန်မာလို မေးနိုင်ပါတယ်။ ဥပမာ — “နွား ဘယ်နှကောင်ရှိလဲ”",
    },
  ]);
  const [input, setInput] = useState("");
  const nextId = useRef(1);

  const send = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || isLoading) return;
    setMessages((prev) => [
      ...prev,
      { id: nextId.current++, role: "user", text: trimmed },
    ]);
    setInput("");
    try {
      const answer = await ask(trimmed).unwrap();
      setMessages((prev) => [
        ...prev,
        { id: nextId.current++, role: "assistant", text: answer.answer },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId.current++,
          role: "assistant",
          text: "ဖြေပေးနိုင်ခြင်း မရှိပါ။ မေးခွန်းကို ပြောင်းပြီး ထပ်ကြိုးစားပါ။",
        },
      ]);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(input);
  };

  return (
    <Card className="flex h-[520px] flex-col">
      <CardHeader>
        <CardTitle>AI Assistant</CardTitle>
        <CardDescription>မြန်မာလို မေးမြန်းနိုင်သော စာရင်းအကူအညီ</CardDescription>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {messages.map((message) => (
            <div
              key={message.id}
              className={cn(
                "flex gap-2",
                message.role === "user" && "flex-row-reverse",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full",
                  message.role === "assistant"
                    ? "bg-secondary text-secondary-foreground"
                    : "bg-primary text-primary-foreground",
                )}
              >
                {message.role === "assistant" ? (
                  <Bot className="size-4" />
                ) : (
                  <User className="size-4" />
                )}
              </span>
              <p
                className={cn(
                  "max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-line",
                  message.role === "assistant"
                    ? "bg-muted text-foreground"
                    : "bg-primary text-primary-foreground",
                )}
              >
                {message.text}
              </p>
            </div>
          ))}
          {isLoading ? (
            <p className="text-xs text-muted-foreground">စဉ်းစားနေသည်…</p>
          ) : null}
          {error ? (
            <p className="text-xs text-destructive">{apiErrorMessage(error)}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => void send(suggestion)}
              className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              {suggestion}
            </button>
          ))}
        </div>

        <form onSubmit={onSubmit} className="flex items-center gap-2">
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="မေးခွန်း ရေးပါ…"
            aria-label="Assistant question"
          />
          <Button
            type="submit"
            size="icon"
            disabled={isLoading || !input.trim()}
            aria-label="Send"
          >
            <SendHorizontal />
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
