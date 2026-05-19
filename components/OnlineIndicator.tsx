interface OnlineIndicatorProps {
  isOnline: boolean
  className?: string
}

export default function OnlineIndicator({ isOnline, className }: OnlineIndicatorProps) {
  if (!isOnline) return null
  return (
    <span
      className={`absolute bottom-0 right-0 w-3 h-3 bg-onlineDot border-2 border-white rounded-full ${className ?? ''}`}
    />
  )
}
