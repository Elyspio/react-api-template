# Deploy the template with Helm and Argo Rollouts

The public repository includes the application, the local Aspire environment and a generic chart. Build, test and scan your own image before publishing it. No delivery credentials, production release or CI workflow are included.

## Prepare a site

1. Install Helm, PowerShell 7, Kubernetes, Argo CD, Argo Rollouts and the kubectl Rollouts plugin. The sample chart targets the `apps` namespace. Adapt the namespace guard if your installation uses a different name.
2. In [site values](../Deployment/environments/prod/values.yaml), set the registry repository, hostname and HTTPS Keycloak URL. Keep authentication enabled. Register a public client using authorization code with PKCE S256, the exact application origin, callbacks `/auth/callback` and `/auth/silent-callback`, and the application root for logout. Configure the API audience in access tokens. The local Aspire realm and demo password are for development only.
3. Create the Kubernetes pull secret `regcred` and the secret `react-api-template-connections` with `ConnectionStrings__MongoDB` (including a database name) and `ConnectionStrings__Redis`. Configure appropriate database permissions, backups and network access. Keep secrets outside Git.
4. Configure Traefik entry points `websecure` for the active Service and `webbeta` for preview. Route the same hostname according to the trusted source network at your proxy. Restrict preview to your proxy. If you use MetalLB instead of a second entry point, set `ingress.previewAddress` and `ingress.proxySourceCidrs` (the real address of each proxy node, not a shared VIP). The proxy then connects to the private Service on port 8444. Configure TLS termination and WebSocket forwarding.
5. Set the repository, branch and least-privilege project in the [Argo CD example](../Deployment/argocd/application.yaml.example). Use your own repository for deployment. Give Argo CD read access and scope its Kubernetes permissions to the intended namespace.

## Release a dated image

Run these commands from your clone. Supply a new UTC tag for each build. Use `-Push` only after reviewing the image and configuring your own registry credentials.

```powershell
./Deployment/Test-Deployment.ps1
$tag = [DateTime]::UtcNow.ToString('yyyy.MM.dd.HHmm')
./Deployment/Build-Image.ps1 -Repository registry.example.org/team/react-api-template -Tag $tag
# Scan and publish the reviewed image to the repository set in the site values.
./Deployment/Deploy.ps1 -Action Bootstrap -Tag $tag
git diff -- Deployment/environments/prod/release.json
```

Commit and push the reviewed release file, then apply your Argo CD Application. The first release becomes active immediately. Verify `/health`, the version in `/conf.js`, Keycloak login and anonymous rejection by the API and SignalR hub.

## Validate an update

Use `./Deployment/Deploy.ps1 -Action Candidate -Tag $tag` with an already published new tag. Commit and push the change. Verify the Rollout has paused at `BlueGreenPause`. Check the stable version from outside the trusted network and the new version from inside it. Verify the version again before approving the switch.

```powershell
kubectl argo rollouts get rollout react-api-template -n apps
kubectl argo rollouts promote react-api-template -n apps
kubectl argo rollouts status react-api-template -n apps
```

To reject a pending update, run `kubectl argo rollouts abort react-api-template -n apps` and restore the stable tag in Git. For an already promoted version, deliver the previous compatible image as a new candidate.

Hangfire runs in the active API pods when `Hangfire:RunServer` is enabled. A projected role file controls activation after promotion. Both revisions share MongoDB, Redis, FusionCache and SignalR. Preview can still write data and enqueue work for active pods. Keep jobs idempotent and maintain backward compatibility during the transition.
