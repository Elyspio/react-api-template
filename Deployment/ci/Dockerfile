# Build once on a trusted builder. The Forgejo runner drops all capabilities.
FROM registry.elylan/elyspio/forgejo-ci-infra:2026.11.14.2126@sha256:9fe43b565c851172e299033aaad1adbdbc456605ee635ca305b0ee35ed70db65 AS infra
FROM mcr.microsoft.com/dotnet/sdk:11.0.101@sha256:6a14ece77c00a311b43289dd63ba7ae5aec70242374648fb9c32e629a1434f7d AS sdk
FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS node
FROM aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36 AS trivy
FROM regclient/regctl:v0.12.0@sha256:bca3e56b307cc7eaae19b9d804a32254f00a042aaa9eabca9b786ac137494100 AS regctl
FROM mongo:8.0@sha256:a41c17abd625b1417858c7c316906cf295f219a8d2fa19340b96be04b3233908 AS mongo
FROM mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe
COPY --from=infra /usr/local/share/ca-certificates/elylan.crt /usr/local/share/ca-certificates/
COPY --from=infra /usr/local/bin/helm /usr/local/bin/
COPY --from=sdk /usr/share/dotnet/ /usr/share/dotnet/
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV DOTNET_ROOT=/usr/share/dotnet PATH="/usr/share/dotnet:${PATH}" NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/elylan.crt
COPY --from=trivy /usr/local/bin/trivy /usr/local/bin/
COPY --from=regctl /regctl /usr/local/bin/
RUN trivy --version && regctl version
RUN update-ca-certificates && npm install -g pnpm@12.29.0 && git --version && dotnet --version && helm version --short && pnpm --version
COPY --from=mongo /usr/bin/mongod /usr/local/bin/
RUN apt-get update && apt-get install -y --no-install-recommends redis-server && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL https://code.forgejo.org/forgejo/runner/releases/download/v12.7.3/forgejo-runner-12.7.3-linux-amd64 -o /usr/local/bin/forgejo-runner \
    && echo "706f718bdf63baa345a1794924eec089be80df9bc38f02cefdc9a492f7c86b83  /usr/local/bin/forgejo-runner" | sha256sum -c - \
    && chmod 755 /usr/local/bin/forgejo-runner
ENV HOME=/home/pwuser
USER 1001:1001
WORKDIR /home/pwuser
RUN mongod --version && redis-server --version && forgejo-runner --version && test -w "$HOME"
