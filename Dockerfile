ARG NODE_VERSION=24
FROM node:${NODE_VERSION}

WORKDIR /app

RUN npm i -g pnpm@10.14.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

ARG COMPAT_PEERS=""
RUN if [ -n "$COMPAT_PEERS" ]; then pnpm add -D $COMPAT_PEERS; fi

COPY src/ src/
COPY test/ test/
COPY examples/ examples/
COPY tsconfig.json tsdown.config.ts eslint.config.mjs .prettierrc.json .prettierignore .env.test ./

RUN pnpm format:check
RUN pnpm lint
RUN pnpm typecheck
RUN pnpm build

CMD ["sh", "-c", "pnpm test && pnpm test:package && pnpm test:integration"]
