import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  /* config options here */
  // "standalone" only for the image (Dockerfile). Every other build keeps the form of `next start`.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  devIndicators: false,
  // next/image is unused; disabling the optimizer removes /_next/image (sharp) from the attack surface
  images: { unoptimized: true },
  // Logical CSS properties stay as Tailwind writes them. For the old browsers of .browserslistrc, Turbopack would
  // turn them into rules with :lang(), and those win over classes that they lost to before.
  experimental: { lightningCssFeatures: { exclude: ['logical-properties'] } },
};

export default nextConfig;
