# 저장소 루트에서 docker build -f apps/web/Dockerfile . 로 실행한다.
FROM node:24-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.3.4 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/admin/package.json apps/admin/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages ./packages
# next build 의 타입 검사가 src/test/*.test.ts 까지 포함하고, 테스트가 contracts/fixtures 를 import 한다 (Next 16.3 · TS 6 에서 실측).
COPY contracts ./contracts
# uv/Flutter 설치는 프론트엔드 이미지 빌드에 필요하지 않다.
RUN pnpm install --frozen-lockfile --filter @truewords/web...
COPY apps/web ./apps/web

ARG NEXT_PUBLIC_API_URL=http://backend:8080
ARG NEXT_PUBLIC_WEB_URL=https://hoondok.woosung.dev
ARG NEXT_PUBLIC_ADMIN_URL=https://hoondok-admin.woosung.dev
# 훈독 플래그. 운영 기본 OFF — deploy-web HOONDOK_ENABLED=1 로만 켠다 (PLAN-HD-001 결정 10).
ARG NEXT_PUBLIC_HOONDOK_ENABLED=0
# 오늘의 책갈피 (PLAN-HD-012 결정 5). 기본 OFF — deploy-web HOONDOK_CARDS=1 로 켠다.
ARG NEXT_PUBLIC_HOONDOK_CARDS=0
# 부엉이 마스코트(빈 상태·오프라인·편성 없는 날). 기본 OFF — 시안 확인 전까지 켜지 않는다.
ARG NEXT_PUBLIC_HOONDOK_MASCOT=0
# 7일 정성(읽기 정성 1a). 기본 OFF — API HOONDOK_PATHS_ENABLED 와 함께 켠다.
ARG NEXT_PUBLIC_HOONDOK_PATHS=0
# 정성 = 책갈피의 기간(방향 C). 기본 OFF — 운영 값은 infra/oracle-vm/build-args.env 가 원본이다.
ARG NEXT_PUBLIC_HOONDOK_JEONGSEONG_THEME=0
# 카카오톡으로 건네기(공개 JavaScript 키). 비우면 카카오 버튼 없이 빌드된다.
ARG NEXT_PUBLIC_KAKAO_JS_KEY=
# Sentry 오류 추적 공개 DSN. 비우면 Sentry 없이 빌드된다(값은 build-args.env 가 원본).
ARG NEXT_PUBLIC_SENTRY_DSN=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_PUBLIC_WEB_URL=$NEXT_PUBLIC_WEB_URL \
    NEXT_PUBLIC_ADMIN_URL=$NEXT_PUBLIC_ADMIN_URL \
    NEXT_PUBLIC_HOONDOK_ENABLED=$NEXT_PUBLIC_HOONDOK_ENABLED \
    NEXT_PUBLIC_HOONDOK_CARDS=$NEXT_PUBLIC_HOONDOK_CARDS \
    NEXT_PUBLIC_HOONDOK_MASCOT=$NEXT_PUBLIC_HOONDOK_MASCOT \
    NEXT_PUBLIC_HOONDOK_PATHS=$NEXT_PUBLIC_HOONDOK_PATHS \
    NEXT_PUBLIC_HOONDOK_JEONGSEONG_THEME=$NEXT_PUBLIC_HOONDOK_JEONGSEONG_THEME \
    NEXT_PUBLIC_KAKAO_JS_KEY=$NEXT_PUBLIC_KAKAO_JS_KEY \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @truewords/web build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001
# 모노레포 standalone entrypoint는 apps/web/server.js다.
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public
USER nextjs
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
