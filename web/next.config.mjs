/** @type {import('next').NextConfig} */
const nextConfig = {
  // Disabled: StrictMode double-invokes effects in dev, which tears down and
  // re-creates the MapLibre map and can leave it blank. Production is unaffected.
  reactStrictMode: false,
};

export default nextConfig;
