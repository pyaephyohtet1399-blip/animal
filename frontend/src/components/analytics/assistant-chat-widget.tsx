"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import { SendHorizontal, Trash2, User, X } from "lucide-react";

import { MarkdownText } from "@/components/shared/markdown-text";
import { Button } from "@/components/ui/button";
import { useAssistantChat } from "@/hooks/use-assistant-chat";
import { cn } from "@/lib/cn";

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
        <div className="flex h-[480px] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-xl">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center overflow-hidden rounded-full">
                <Image
                  src="/ai-analytics.png"
                  alt=""
                  width={32}
                  height={32}
                  className="size-full object-cover"
                />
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
                    "flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full",
                    message.role === "assistant"
                      ? "bg-secondary text-secondary-foreground"
                      : "bg-primary text-primary-foreground",
                  )}
                >
                  {message.role === "assistant" ? (
                    <Image
                      src="/ai-analytics.png"
                      alt=""
                      width={24}
                      height={24}
                      className="size-full object-cover"
                    />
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
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                placeholder="မေးခွန်း ရေးပါ…"
                aria-label="Assistant question"
                className="scrollbar-none max-h-24 min-h-9 w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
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

      <div className="group relative flex items-center">
        {!open ? (
          <span className="pointer-events-none absolute right-full mr-3 rounded-lg border border-border bg-card px-3 py-1.5 text-xs whitespace-nowrap text-foreground opacity-0 shadow-md transition-opacity duration-200 group-hover:opacity-100">
            AI chatbox မှာ မေးမြန်းနိုင်ပါတယ်
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label={open ? "Close AI assistant" : "Open AI assistant"}
          className="relative flex size-12 items-center justify-center overflow-hidden rounded-full shadow-lg transition-transform hover:scale-105 active:scale-95"
        >
          <Image
            src="/ai-analytics.png"
            alt="AI Assistant"
            width={48}
            height={48}
            className="size-full object-cover"
          />
          {open ? (
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
              <X className="size-5" />
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}
