"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Bot, SendHorizontal, Trash2, User, X } from "lucide-react";

import { MarkdownText } from "@/components/shared/markdown-text";
import { Button } from "@/components/ui/button";
import { useAssistantChat } from "@/hooks/use-assistant-chat";
import { cn } from "@/lib/cn";

const SUGGESTIONS = [
  "ကြက်အကောင်ရေ အများဆုံး ရွာက ဘယ်ရွာလဲ",
  "ဒီမြို့နယ်ရဲ့ တိရစ္ဆာန်စာရင်းကို အကျဉ်းချုပ်ပြပါ",
  "နွားအမျိုးအစားတွေ ဘာတွေရှိလဲ",
  "အိမ်ထောင်စု ဘယ်နှစုရှိလဲ",
];

/**
 * Floating assistant available on every authenticated page: a bottom-right
 * chat icon that opens a compact ChatGPT-style panel.
 */
export function AssistantChatWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { messages, send, clear, isLoading } = useAssistantChat({
    storageKey: "assistant-chat-widget",
  });

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, isLoading, open]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 96)}px`;
  }, [input, open]);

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
    <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-3 sm:right-6 sm:bottom-6">
      {open ? (
        <div className="flex h-[500px] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-2xl">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Bot className="size-4" />
              </span>
              <div>
                <p className="text-sm font-semibold">AI Assistant</p>
                <p className="text-xs text-muted-foreground">မြန်မာလို မေးနိုင်သည်</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={clear}
                disabled={messages.length === 1}
                aria-label="Clear chat"
              >
                <Trash2 />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
              >
                <X />
              </Button>
            </div>
          </div>

          <div
            ref={listRef}
            aria-live="polite"
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3"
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
                    "flex size-6 shrink-0 items-center justify-center rounded-full",
                    message.role === "assistant"
                      ? "bg-secondary text-secondary-foreground"
                      : "bg-primary text-primary-foreground",
                  )}
                >
                  {message.role === "assistant" ? (
                    <Bot className="size-3.5" />
                  ) : (
                    <User className="size-3.5" />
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

          <div className="border-t border-border px-3 py-2">
            {messages.length === 1 ? (
              <div className="flex flex-wrap gap-1.5 pb-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => void send(suggestion)}
                    className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted"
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
                className="max-h-24 min-h-9 w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
              />
              <Button
                type="button"
                size="icon"
                className="size-9"
                onClick={submit}
                disabled={isLoading || !input.trim()}
                aria-label="Send"
              >
                <SendHorizontal />
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <Button
        size="icon"
        className="size-14 rounded-full shadow-lg"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Close AI assistant" : "Open AI assistant"}
      >
        {open ? <X className="size-6" /> : <Bot className="size-6" />}
      </Button>
    </div>
  );
}
