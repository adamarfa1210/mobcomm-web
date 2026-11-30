/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@mobcomm/shared'],
  images: {
    unoptimized: true,
  },
  async rewrites() {
    const apiUrl =
      globalThis.process?.env?.INTERNAL_API_URL ??
      globalThis.process?.env?.NEXT_PUBLIC_API_URL ??
      'http://127.0.0.1:4000';
    return [
      {
        source: '/api/:path*',
        destination: `${apiUrl}/api/:path*`,
      },
      {
        source: '/uploads/:path*',
        destination: `${apiUrl}/uploads/:path*`,
      },
    ];
  },
};

export default nextConfig;
