# syntax=docker/dockerfile:1

# --- Giai đoạn 1: build trang tĩnh ---------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

# Chỉ chép file khai báo phụ thuộc trước để lớp cài đặt được cache khi mã nguồn đổi.
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
# `pnpm build` chạy tsc rồi vite build; lỗi kiểu dữ liệu sẽ làm hỏng bước build.
RUN pnpm build

# --- Giai đoạn 2: phục vụ bằng nginx (không còn Node, không có API, không cần khóa) -----------------
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
