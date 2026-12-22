import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Minimal markdown renderer for chat replies: paragraphs, **bold**, `code`,
 * bullet/numbered lists and pipe tables. Deliberately dependency-free.
 */

const inline = (text: string, keyPrefix: string): ReactNode[] => {
  const parts: ReactNode[] = [];
  const regex = /(\*\*.+?\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**")) {
      parts.push(
        <strong key={`${keyPrefix}-b-${index}`}>{token.slice(2, -2)}</strong>,
      );
    } else {
      parts.push(
        <code
          key={`${keyPrefix}-c-${index}`}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = match.index + token.length;
    index += 1;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
};

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const isSeparator = (line: string): boolean =>
  /^\|?[\s:|-]+\|?$/.test(line) && line.includes("-");

export function MarkdownText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (trimmed.startsWith("|")) {
      const rows: string[] = [];
      while (index < lines.length && (lines[index] ?? "").trim().startsWith("|")) {
        if (!isSeparator(lines[index] ?? "")) rows.push(lines[index] ?? "");
        index += 1;
      }
      if (rows.length) {
        const header = splitRow(rows[0] ?? "");
        blocks.push(
          <div key={`table-${blocks.length}`} className="my-1.5 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  {header.map((cell, cellIndex) => (
                    <th
                      key={cellIndex}
                      className="border border-border bg-muted px-2 py-1 text-left font-medium"
                    >
                      {inline(cell, `th-${cellIndex}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(1).map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {splitRow(row).map((cell, cellIndex) => (
                      <td
                        key={cellIndex}
                        className="border border-border px-2 py-1 align-top"
                      >
                        {inline(cell, `td-${rowIndex}-${cellIndex}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
      }
      continue;
    }

    if (/^[-*]\s/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*]\s/.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(/^\s*[-*]\s/, ""));
        index += 1;
      }
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="my-1 list-disc space-y-0.5 pl-5">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item, `li-${itemIndex}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+\.\s/.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(/^\s*\d+\.\s/, ""));
        index += 1;
      }
      blocks.push(
        <ol key={`ol-${blocks.length}`} className="my-1 list-decimal space-y-0.5 pl-5">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item, `oli-${itemIndex}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    blocks.push(
      <p key={`p-${blocks.length}`} className="my-0.5">
        {inline(line, `p-${blocks.length}`)}
      </p>,
    );
    index += 1;
  }

  return (
    <div className={cn("text-sm leading-relaxed break-words", className)}>
      {blocks}
    </div>
  );
}
