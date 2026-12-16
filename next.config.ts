import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  /* config options here */
  devIndicators: false,
  // next/image is unused; disabling the optimizer removes /_next/image (sharp) from the attack surface
  images: { unoptimized: true },
};

export default nextConfig;
