'use client'

// TODO: Replace with Qwen3.5-2B NLP service call
const SUGGESTIONS = ['On my way!', 'Got it, thanks!', 'Can we talk later?']

interface ChatNowSuggestionsProps {
  onSelect: (text: string) => void
}

export default function ChatNowSuggestions({ onSelect }: ChatNowSuggestionsProps) {
  return (
    <div className="flex gap-2 mb-2 flex-wrap">
      {SUGGESTIONS.map((suggestion) => (
        <button
          key={suggestion}
          onClick={() => onSelect(suggestion)}
          className="px-3 py-1.5 text-sm bg-blue-50 text-primary border border-primary/20 rounded-full hover:bg-blue-100 transition-colors duration-150 cursor-pointer"
        >
          {suggestion}
        </button>
      ))}
    </div>
  )
}
