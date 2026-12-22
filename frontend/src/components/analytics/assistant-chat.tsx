"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Bot, SendHorizontal, Trash2, User } from "lucide-react";

import { MarkdownText } from "@/components/shared/markdown-text";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAssistantChat } from "@/hooks/use-assistant-chat";
import { cn } from "@/lib/cn";

const SUGGESTIONS = [
  "ကြက်အကောင်ရေ အများဆုံး ရွာက ဘယ်ရွာလဲ",
  "မြို့နယ်တစ်ခုမှာ ကျေးရွာဘယ်နှစ်ရွာရှိလဲ",
  "ပျမ်းမျှ အိမ်ထောင်စု ဘယ်လောက်ရှိလဲ",
  "နွားအမျိုးအစားတစ်ခုချင်းစီကို ရှင်းပြပါ",
];

/** ChatGPT-style assistant card used on the AI Analytics page. */
export function AssistantChat() {
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { messages, send, clear, isLoading } = useAssistantChat({
    storageKey: "assistant-chat-card",
  });

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, isLoading]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 96)}px`;
  }, [input]);

  const submit = () => {
    const value = input;
    setInput("");
    void send(value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <Card className="flex h-[520px] flex-col">
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>AI Assistant</CardTitle>
          <CardDescription>မြန်မာလို မေးမြန်းနိုင်သော စာရင်းအကူအညီ</CardDescription>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={clear}
          disabled={messages.length === 1}
          aria-label="Clear chat"
        >
          <Trash2 />
        </Button>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
        <div
          ref={listRef}
          aria-live="polite"
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1"
        >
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
              <div
                className={cn(
                  "max-w-[85%] rounded-lg px-3 py-2",
                  message.role === "assistant"
                    ? message.isError
                      ? "bg-destructive/10 text-destructive"
                      : "bg-muted text-foreground"
                    : "bg-primary text-sm text-primary-foreground",
                )}
              >
                {message.role === "assistant" ? (
                  <>
                    <MarkdownText text={message.text} />
                    {message.isFallback ? (
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        Gemini မရနိုင်သဖြင့် ဒေတာ assistant ဖြင့် ဖြေထားသည်
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="whitespace-pre-line">{message.text}</p>
                )}
              </div>
            </div>
          ))}
          {isLoading ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-primary" />
              စဉ်းစားနေသည်…
            </p>
          ) : null}
        </div>

        {messages.length === 1 ? (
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
        ) : null}

        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder="မေးခွန်း ရေးပါ… (Shift+Enter = လိုင်းအသစ်)"
            aria-label="Assistant question"
            className="max-h-24 min-h-10 w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
          />
          <Button
            type="button"
            size="icon"
            onClick={submit}
            disabled={isLoading || !input.trim()}
            aria-label="Send"
          >
            <SendHorizontal />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
