/** @type {import('next').NextConfig} */
const nextConfig = {
  // Disabled: StrictMode double-invokes effects in dev, which tears down and
  // re-creates the MapLibre map and can leave it blank. Production is unaffected.
  reactStrictMode: false,

  /**
   * English on clean URLs, Urdu under /ur.
   *
   * Every route lives under app/[lang]/, so `/bill` has to reach `/en/bill`
   * somehow. A rewrite does it at the CDN edge with no runtime cost; middleware
   * would do the same thing but add an edge function invocation to every single
   * request on a site that is otherwise entirely static, and buys only
   * Accept-Language sniffing, which we do not want (the URL is the state).
   *
   * NOT `i18n: { locales, defaultLocale }` — that config key is Pages-Router
   * only and is silently ignored by the App Router. It looks like it works
   * because nothing errors.
   */
  async redirects() {
    // Canonicalise the internal form. Runs before rewrites, so no loop.
    return [{ source: '/en/:path*', destination: '/:path*', permanent: true }];
  },

  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', destination: '/en' },
        {
          /**
           * Everything that is not already localised, not an API call, not a
           * Next internal, and not a file.
           *
           * The exclusions are load-bearing, not defensive. `public/data/`
           * holds every GeoJSON the maps fetch; if the rewrite swallows it,
           * /explore and /failures render blank with no build error and no
           * console message.
           */
          source:
            '/:path((?!ur(?:/|$))(?!en(?:/|$))(?!api/)(?!_next/)(?!data/)(?!team/)(?!logo/)(?!.*\\.).*)',
          destination: '/en/:path',
        },
      ],
    };
  },
};

export default nextConfig;
