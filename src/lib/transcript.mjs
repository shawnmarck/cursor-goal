import { existsSync, readFileSync } from 'node:fs';
import { TRANSCRIPT_TAIL_CHARS } from './constants.mjs';

export function readTranscriptTail(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) {
    return { text: '', lastAssistant: '' };
  }
  try {
    const raw = readFileSync(transcriptPath, 'utf8');
    const text = raw.slice(-TRANSCRIPT_TAIL_CHARS);
  const lastAssistant = extractLastAssistant(raw);
    return { text, lastAssistant };
  } catch {
    return { text: '', lastAssistant: '' };
  }
}

function extractLastAssistant(raw) {
  const lines = raw.split('\n');
  let chunks = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.role === 'assistant' || obj.type === 'assistant') {
        const content =
          obj.content ??
          obj.text ??
          obj.message?.content ??
          obj.message ??
          '';
        if (typeof content === 'string' && content.trim()) {
          chunks.unshift(content);
        } else if (Array.isArray(content)) {
          const text = content
            .map((part) =>
              typeof part === 'string' ? part : part?.text ?? part?.content ?? '',
            )
            .join('\n');
          if (text.trim()) chunks.unshift(text);
        }
        if (chunks.join('\n').length > 4000) break;
      }
    } catch {
      chunks.unshift(line);
    }
  }
  const joined = chunks.join('\n').trim();
  return joined.slice(-4000);
}
