# The production image of the widget. .github/workflows/image.yml builds it with .github/app-image, which names
# the Node base image: so NODE_IMAGE has no default here. README.md says how to build your own.
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS build
WORKDIR /app
# NEXT_OUTPUT: next.config.ts writes the self-contained server only for this image.
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
# The live widget is installed from package-lock.json, so the image is too. pnpm-lock.yaml has older versions of
# some packages, livekit-client and livekit-server-sdk among them.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The public value (deploy/public-values). A name with no ARG here does not reach the build.
ARG NEXT_PUBLIC_CONN_DETAILS_ENDPOINT
# The address must be whole before the build, and be in the script of the popup and in the pages after it.
# These are the two steps of "build" in package.json, which calls pnpm. The build checks the types. The lint is
# in the job check of image.yml: with the prettier of package-lock.json it wants another format.
RUN node lib/check-widget-endpoint.mjs \
 && npx --no-install next build --no-lint && npx --no-install webpack \
 && node lib/check-widget-endpoint.mjs public/embed-popup.js .next/static

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3091
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/lib/require-settings.mjs ./
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=1s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# The first file stops the start when a setting is missing that a call needs. /healthz cannot see that.
CMD ["node", "--import", "./require-settings.mjs", "server.js"]
