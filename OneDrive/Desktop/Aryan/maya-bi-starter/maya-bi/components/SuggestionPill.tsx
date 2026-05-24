'use client';

import { containsHebrew } from './ChatBubble';

interface SuggestionPillProps {
  text: string;
  onClick?: (text: string) => void;
}

export function SuggestionPill({ text, onClick }: SuggestionPillProps) {
  const isHebrew = containsHebrew(text);
  return (
    <button
      type="button"
      dir={isHebrew ? 'rtl' : 'ltr'}
      onClick={() => onClick?.(text)}
      className={`text-sm rounded-full bg-white text-maya-600 border border-maya-200 hover:border-maya-400 hover:bg-maya-50 active:bg-maya-100 transition-colors px-3.5 py-1.5 shadow-sm whitespace-nowrap ${
        isHebrew ? 'font-hebrew' : 'font-sans'
      }`}
    >
      {text}
    </button>
  );
}
