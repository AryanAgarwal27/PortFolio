/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: ['better-sqlite3'],
    // Force the seeded SQLite file to be bundled into the /api/chat
    // serverless function on Vercel — otherwise Next's file tracer omits
    // it (it's not imported by JS, only read at runtime by better-sqlite3).
    outputFileTracingIncludes: {
      '/api/chat': ['./data/maya.db'],
    },
  },
};

module.exports = nextConfig;
