#!/usr/bin/env bash
# Run from the repository root, after compiling the application and rendering its container.
set -euo pipefail
umask 077
archive=/tmp/application.tar.gz
reports=/tmp/review-reports
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$reports" "$work/config"
sha256sum "$archive" > "$reports/application.sha256"
cp docs/helm-manuel.html "$reports/"
helm template react-api-template Deployment/helm --namespace prod -f Deployment/environments/prod/values.yaml --set requireSite=true --set-string image.tag="${RELEASE_TAG:?Expected a dated tag}" > "$work/config/release.yaml"
cp Deployment/ci/Dockerfile "$work/config/Dockerfile"

# Raw secret matches and code excerpts never enter the uploaded directory.
# Render the PodSpec separately because config scanners may skip Rollout CRDs.
{
  echo "apiVersion: v1"
  echo "kind: Pod"
  echo "metadata: {name: demo, namespace: prod}"
  awk '/^kind: Rollout$/ {rollout=1} /^---/ {rollout=0; pod=0} rollout && /^    spec:$/ {pod=1} pod {print substr($0,5)}' "$work/config/release.yaml"
} > "$work/config/pod.yaml"
grep -q '^  containers:' "$work/config/pod.yaml"
unset GITHUB_TOKEN
trivy fs --db-repository mirror.gcr.io/aquasec/trivy-db:2 --db-repository ghcr.io/aquasecurity/trivy-db:2 --no-progress --scanners vuln,secret --include-dev-deps --skip-dirs '**/node_modules' --skip-dirs '**/.git' --skip-dirs '**/dist' \
  --format json --output "$work/source.json" .
trivy config --format json --output "$work/config.json" "$work/config"
trivy image --input "$archive" --no-progress --scanners vuln,secret --image-config-scanners misconfig,secret \
  --exit-on-eol 1 --list-all-pkgs --format json --output "$work/image.json"
trivy convert --format cyclonedx --output "$reports/application.cdx.json" "$work/image.json"
trivy version > "$reports/trivy.txt"
node Deployment/ci/policy.mjs "$work" "$reports"
