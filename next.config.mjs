// Where the mlx-lm FastAPI server lives. The Next.js server proxies
// /llm/* to it, so the browser only ever talks to the Next origin —
// no CORS, and a single ngrok tunnel (on the Next port) is enough.
// Use 127.0.0.1, not localhost: on macOS localhost resolves to ::1 (IPv6)
// first, but the mlx-lm server binds IPv4 only → "socket hang up"/ECONNRESET.
const LLM_SERVER = process.env.LLM_SERVER || 'http://127.0.0.1:8000'

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [{ source: '/llm/:path*', destination: `${LLM_SERVER}/:path*` }]
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
        ],
      },
    ]
  },
}

export default nextConfig
