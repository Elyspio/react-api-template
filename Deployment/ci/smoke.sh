#!/usr/bin/env bash
set -euo pipefail

cd Example.Api/Example.Api.Web/bin/Release/net11.0/linux-x64/publish
export ASPNETCORE_ENVIRONMENT=Production ASPNETCORE_URLS=http://127.0.0.1:5098
export ConnectionStrings__MongoDB="${TEST_MONGO_URL:?}" ConnectionStrings__Redis="${TEST_REDIS_URL:?}"
export services__keycloak__https__0=https://auth.example.invalid Authentication__RequireLogin=true
export Frontend__Version="${RELEASE_TAG:?}" Frontend__ClientId=a-react-api-demo Keycloak__Realm=apps
export Hangfire__RoleFile=/tmp/rollout-role
echo preview > "$Hangfire__RoleFile"
dotnet Example.Api.Web.dll &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT

curl -fsS --retry 20 --retry-delay 1 --retry-all-errors --max-time 5 "$ASPNETCORE_URLS/health"
curl -fsS "$ASPNETCORE_URLS/alive"
curl -fsS "$ASPNETCORE_URLS/" | grep -q 'id="root"'
curl -fsS "$ASPNETCORE_URLS/conf.js" | grep -Fq "$RELEASE_TAG"
test "$(curl -sS -o /dev/null -w '%{http_code}' "$ASPNETCORE_URLS/api/todo")" = 401
test "$(curl -sS -X POST -o /dev/null -w '%{http_code}' "$ASPNETCORE_URLS/api/hubs/todos/negotiate?negotiateVersion=1")" = 401
