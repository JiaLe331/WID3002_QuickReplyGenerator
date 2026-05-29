// Where the mlx-lm FastAPI server lives. The Next.js server proxies
// /llm/* to it, so the browser only ever talks to the Next origin —
// no CORS, and a single ngrok tunnel (on the Next port) is enough.
const LLM_SERVER = process.env.LLM_SERVER || 'http://localhost:8000'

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
