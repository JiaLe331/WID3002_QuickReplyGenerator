export default function ChatDefaultPage() {
  return (
    <div className="flex h-full items-center justify-center bg-chatBg">
      <div className="text-center">
        <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#2B7FFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </div>
        <p className="text-xl font-semibold text-gray-700">Select a conversation</p>
        <p className="text-sm text-gray-400 mt-1">Choose someone from the sidebar to start chatting</p>
      </div>
    </div>
  )
}
