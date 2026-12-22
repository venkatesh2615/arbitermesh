/**
 * Optimistic auto-closing streaming Markdown renderer with zero dependencies.
 *
 * Security model:
 * - Raw HTML is escaped BEFORE any Markdown formatting transforms run.
 * - URLs are strictly allowlisted (http, https, mailto, or safe relative paths).
 * - While `streaming === true`, dangling code fences, inline backticks, bold
 *   markers, and partial table rows auto-close cleanly to prevent UI flicker.
 */

const SAFE_URL_RE = /^(https?:\/\/|mailto:|\/(?!\/)|\.\/|#)/i;

export function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Stabilize incomplete streaming Markdown chunks before parsing.
 *
 * :param text: Accumulated message buffer.
 * :param streaming: True while TEXT_MESSAGE_CONTENT chunks are still arriving.
 * :return: Stabilized Markdown string safe to render without layout jump.
 */
export function stabilizeStreamingMarkdown(text, streaming = false) {
  let out = String(text ?? "").replace(/\r\n/g, "\n");
  if (!streaming) return out;

  // Close dangling triple-backtick code fence.
  const fenceMatches = out.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    out += "\n```";
  }

  // Only balance inline markers on the trailing line outside code fences.
  const lines = out.split("\n");
  const last = lines[lines.length - 1] ?? "";
  const inFence = (out.slice(0, out.length - last.length).match(/```/g)?.length ?? 0) % 2 === 1;
  if (!inFence) {
    let fixed = last;
    const ticks = (fixed.match(/`/g) || []).length;
    if (ticks % 2 === 1) fixed += "`";
    const bolds = (fixed.match(/\*\*/g) || []).length;
    if (bolds % 2 === 1) fixed += "**";
    lines[lines.length - 1] = fixed;
    out = lines.join("\n");
  }
  return out;
}

/**
 * Lightweight, safe syntax highlighter for fenced code blocks.
 * Runs strictly on already-escaped HTML text.
 */
function highlightEscapedCode(escaped, lang = "") {
  const l = lang.toLowerCase();
  if (!["js", "javascript", "mjs", "ts", "typescript", "json", "py", "python", "hocon", "bash", "sh"].includes(l)) {
    return escaped;
  }
  return escaped
    .replace(/(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;)/g, '<span class="md-tok-str">$1</span>')
    .replace(/\b(const|let|var|function|return|export|import|from|async|await|if|else|for|while|class|new|true|false|null|def|try|catch)\b/g, '<span class="md-tok-kw">$1</span>')
    .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="md-tok-num">$1</span>');
}

function renderInline(raw) {
  let s = escapeHtml(raw);
  const codeTokens = [];
  s = s.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code class="md-inline-code">${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // Links [label](url)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
    const decoded = href.replace(/&amp;/g, "&");
    if (!SAFE_URL_RE.test(decoded)) return label;
    const isExt = /^https?:\/\//i.test(decoded);
    const attrs = isExt ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${href}" class="md-link"${attrs}>${label}</a>`;
  });

  // Inline citation chips like [1]
  s = s.replace(/\[(\d{1,2})\]/g, '<span class="md-cite">[$1]</span>');

  // Bold, italic, strikethrough
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");

  // Restore inline code tokens
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => codeTokens[Number(idx)] || "");
  return s;
}

function isTableSeparator(line) {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(line.trim());
}

function splitTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * Parse stabilized Markdown into safe HTML suitable for streaming assistant bubbles.
 *
 * :param raw: Raw Markdown content string.
 * :param opts: `{ streaming?: boolean }`.
 * :return: Safe HTML string.
 */
export function renderStreamingMarkdown(raw, { streaming = false } = {}) {
  const src = stabilizeStreamingMarkdown(raw, streaming);
  if (!src.trim()) return "";

  const lines = src.split("\n");
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block ```lang
    const fence = line.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fence) {
      const lang = fence[1] || "text";
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      const rawCode = codeLines.join("\n");
      const highlighted = highlightEscapedCode(escapeHtml(rawCode), lang);
      html.push(
        `<div class="md-codeblock">` +
          `<div class="md-code-head"><span class="md-code-lang">${escapeHtml(lang)}</span>` +
          `<button type="button" class="md-copy-btn" data-copy-code="${escapeHtml(rawCode)}">Copy</button></div>` +
          `<pre><code>${highlighted}</code></pre>` +
        `</div>`
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_]){3,}\s*$/.test(line)) {
      html.push("<hr class=\"md-hr\" />");
      i += 1;
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const lvl = heading[1].length;
      html.push(`<h${lvl} class="md-h${lvl}">${renderInline(heading[2])}</h${lvl}>`);
      i += 1;
      continue;
    }

    // GFM Table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${headers.map((_h, colIdx) => `<td>${renderInline(r[colIdx] ?? "")}</td>`).join("")}</tr>`)
        .join("")}</tbody>`;
      html.push(
        `<div class="md-table-block">` +
          `<div class="md-table-bar">` +
            `<span class="md-table-meta">${headers.length} cols · ${rows.length} rows</span>` +
            `<button type="button" class="md-table-expand-btn" aria-label="Expand table">Expand ↗</button>` +
          `</div>` +
          `<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>` +
        `</div>`
      );
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      html.push(`<blockquote class="md-quote">${qLines.map((q) => renderInline(q)).join("<br />")}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const body = lines[i].replace(/^\s*[-*]\s+/, "");
        const check = body.match(/^\[(x|X| )\]\s+(.+)$/);
        if (check) {
          const checked = check[1].toLowerCase() === "x";
          items.push(`<li class="md-task"><input type="checkbox" disabled ${checked ? "checked" : ""} /> <span>${renderInline(check[2])}</span></li>`);
        } else {
          items.push(`<li>${renderInline(body)}</li>`);
        }
        i += 1;
      }
      html.push(`<ul class="md-list">${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      html.push(`<ol class="md-list">${items.join("")}</ol>`);
      continue;
    }

    // Paragraph (coalesce contiguous plain lines)
    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(```|#{1,4}\s|\s*>\s?|\s*[-*]\s+|\s*\d+\.\s+|\s*([-*_]){3,}\s*$)/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      pLines.push(lines[i]);
      i += 1;
    }
    html.push(`<p class="md-p">${pLines.map((p) => renderInline(p)).join("<br />")}</p>`);
  }

  return html.join("");
}

/**
 * Split `<think>...</think>` or `<reasoning>...</reasoning>` tags from a model chunk
 * so internal reasoning renders inside a collapsible AG-UI reasoning accordion.
 *
 * :param fullText: Accumulated raw assistant output.
 * :return: `{ reasoning, answer, thinkingOpen }`.
 */
export function splitReasoningContent(fullText) {
  const text = String(fullText ?? "");
  const openRe = /<(think|thought|reasoning)>/i;
  const closeRe = /<\/(think|thought|reasoning)>/i;
  const openMatch = text.match(openRe);
  if (!openMatch || openMatch.index === undefined) {
    return { reasoning: "", answer: text, thinkingOpen: false };
  }
  const before = text.slice(0, openMatch.index);
  const afterOpen = text.slice(openMatch.index + openMatch[0].length);
  const closeMatch = afterOpen.match(closeRe);
  if (!closeMatch || closeMatch.index === undefined) {
    return {
      reasoning: afterOpen.trim(),
      answer: before.trim(),
      thinkingOpen: true,
    };
  }
  const reasoning = afterOpen.slice(0, closeMatch.index).trim();
  const afterClose = afterOpen.slice(closeMatch.index + closeMatch[0].length);
  return {
    reasoning,
    answer: `${before}${afterClose}`.trim(),
    thinkingOpen: false,
  };
}
