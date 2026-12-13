# Livrer la démo avec Forgejo, Helm et Argo Rollouts

Une seule application sur [demo.elyspio.fr](https://demo.elyspio.fr), un namespace Kubernetes `prod` et deux Services. Depuis Internet, les comptes autorisés accèdent à la version active. Depuis le LAN ou le VPN, ces mêmes comptes voient la candidate dès qu’elle est prête. Le domaine reste identique.

## Préparer le cluster et la première version

Le [dépôt Forgejo privé](https://git.dev.elylan/elyspio/react-api-demo) porte la livraison. Le template de départ garde son tag vide. Pour une autre application, change le dépôt, le nom de release, le domaine, la base, les identifiants OIDC et l’adresse privée. N’applique jamais le site de la démo tel quel à une deuxième application.

1. Installe Argo CD dans `argocd` avec le chart `argo/argo-cd` 10.20.9 et les valeurs de `Deployment/platform/argocd.yaml`. Installe `argo/argo-rollouts` 2.44.0 dans `prod` avec `rollouts.yaml`. Applique `rbac.yaml` puis `Deployment/argocd/project.yaml`. Le projet limite la source Git et les ressources autorisées. Le contrôleur ne lit pas les Secrets de prod.
2. Enregistre le dépôt SSH dans Argo CD avec une clé de déploiement en lecture seule, limitée au projet `demo`. Vérifie la clé publique du serveur SSH. L’interface Argo reste interne.
3. Prépare le Secret `regcred` pour lire le registre dans `prod` et `demo-ci`. Pour une installation neuve, `Deployment/platform/Initialize-DemoData.ps1 -Context default` crée les secrets et démarre MongoDB et Redis. Sauvegarde les secrets et les données de façon chiffrée avant toute restauration. Un PVC Longhorn répliqué ne remplace pas une sauvegarde.
4. Dans le realm Keycloak `apps`, réserve le client public `a-react-api-demo` au flux code avec PKCE S256. Autorise uniquement les retours HTTPS de ce domaine sur `/auth/callback` et `/auth/silent-callback`, et la racine pour la déconnexion. Ajoute l’audience `react-api-demo-api` au jeton d’accès. L’accès repose sur les comptes du realm. Pour un sous-ensemble, ajoute un rôle et une politique API.
5. Contrôle le contexte avec `kubectl config current-context`. Installe le plugin `kubectl argo rollouts` v1.11.0 pour les commandes ci-dessous. Les exemples utilisent le contexte local `default`.

## Brancher le même domaine sur deux versions

HAProxy termine le TLS et choisit le backend selon l’adresse **source de la connexion**. Le nom DNS et la session SSO restent identiques. La règle LAN doit précéder celle du domaine seul.

| Origine | Backend HAProxy | Chemin Kubernetes |
| --- | --- | --- |
| LAN ou VPN reconnu par `elylan_net` | `demo_preview` | MetalLB privé `10.0.1.124:8444` → Service preview |
| Autres origines | `kube` | Traefik `10.0.1.120:443` → Ingress actif → Service actif |

Le chemin privé de la démo contourne le Traefik partagé. Le Service preview accepte exclusivement la source HAProxy `10.0.0.20/32`, conserve l’adresse source et n’alloue aucun NodePort applicatif. L’affinité par IP maintient les requêtes SignalR du proxy sur le même pod. Pour un gros volume LAN, cette affinité peut surcharger un seul pod. Préfère alors un point d’entrée privé avec affinité par cookie. Le chart générique conserve cette variante `webbeta` lorsque `ingress.previewAddress` est vide.

Le fichier `Deployment/network/haproxy.cfg.example` montre les règles à intégrer au frontend HTTPS existant. Les plages locales actuelles sont `10.0.0.0/8` et `192.168.11.0/24`. Si un autre proxy se place en amont et masque la source, revois la règle avant de publier. N’utilise aucun en-tête fourni par le navigateur pour choisir la version. Vérifie le refus d’accès direct au port privé.

## Publier une image et initialiser Git

Le [pipeline Forgejo](https://git.dev.elylan/elyspio/react-api-demo/actions) se déclenche sur les changements applicatifs de `main`. Il contrôle Helm, lance les tests .NET, React et Playwright puis publie l’API et son front dans une même archive. Il vérifie le démarrage, les refus anonymes et analyse les sources, le Pod rendu et l’image avec Trivy. Les secrets détectés, les alertes HIGH ou CRITICAL et les analyses manquantes bloquent la publication. Le rapport expurgé et l’inventaire CycloneDX sont joints au run.

Le runner `demo-k3s` est réservé au dépôt privé. Construis l’image d’outillage de `Deployment/ci/Dockerfile` sur une machine de confiance, puis crée le namespace `demo-ci` avec le profil Pod Security restricted et le secret de lecture du registre. Exécute `Deployment/platform/Register-DemoRunner.ps1 -Context default` et applique `runner.yaml`. Le mode host s’exécute dans le conteneur du runner, sans socket Docker ni jeton Kubernetes. Réserve-le à du code de confiance. Configure les secrets Forgejo `REGISTRY_USERNAME` et `REGISTRY_PASSWORD` avec des droits de publication limités au dépôt d’images.

Récupère le tag UTC de la dernière étape réussie. La CI refuse de réécrire un tag existant. Le digest reste une preuve de contrôle dans le journal. Tu choisis quand présenter la version en modifiant le tag dans Git. Pour l’installation initiale uniquement, lance dans le clone privé les commandes suivantes.

```powershell
$tag = Read-Host "Tag publié par Forgejo"
./Deployment/Deploy.ps1 -Action Bootstrap -Tag $tag
git diff -- Deployment/environments/prod/release.json
git add -- Deployment/environments/prod/release.json
git commit -m "Initialiser la démo avec $tag" -- Deployment/environments/prod/release.json
git push origin main
kubectl --context default apply -f Deployment/argocd/application.yaml
```

La première révision devient directement active. Si le Traefik du site ne renseigne pas l’adresse de l’Ingress, exécute `./Deployment/platform/Publish-DemoIngressAddress.ps1 -Context default` une fois les pods prêts. Ce script vérifie le tag servi par Traefik puis publie l’adresse du répartiteur existant dans le statut de cet Ingress. Répète ce contrôle après une recréation de l’Ingress. Vérifie les deux pods, la santé, le SSO et les refus anonymes avant d’ouvrir le domaine dans HAProxy. Les mises à jour suivantes attendent une promotion manuelle.

## Préparer la candidate et faire la recette

**Exemple.** Un correctif SignalR est disponible au registre. L’API active utilise `2026.12.10.0915`. Seul le tag de l’image change dans Git. Cette étape suppose l’initialisation terminée.

```powershell
$tag = '2026.12.13.1430'
$ctx = 'default'
$app = 'react-api-template'
./Deployment/Deploy.ps1 -Tag $tag -RenderOnly
./Deployment/Deploy.ps1 -Tag $tag
git diff -- Deployment/environments/prod/release.json
```

Après revue, publie la modification sur la branche suivie, directement ou par PR selon ton dépôt. Un autre tag web reçu pendant la recette remplace la candidate. Garde une seule livraison ouverte et revérifie le tag juste avant la promotion.

```powershell
git add -- Deployment/environments/prod/release.json
git commit -m "Préparer la version web $tag" -- Deployment/environments/prod/release.json
git push
```

Attends la synchronisation Argo CD. Vérifie que le Rollout affiche le bon tag, l’état `Paused` et la raison `BlueGreenPause`. Une première synchronisation, un échec de démarrage et une pause volontaire demandent des actions différentes.

```powershell
kubectl argo rollouts get rollout $app -n prod --context $ctx
kubectl --context $ctx -n prod get svc "$app-active" "$app-preview" -o wide
kubectl --context $ctx -n prod get pods -l "app.kubernetes.io/instance=$app" -L rollout-role,app.kubernetes.io/version
```

1. Depuis Internet, VPN coupé, ouvre `/conf.js` et contrôle le tag stable. L’en-tête `branche: 1` et un faux `X-Forwarded-For` ne doivent rien changer. Vérifie aussi que le port privé est inaccessible.
2. Depuis le LAN ou VPN autorisé, recharge entièrement la page. Contrôle le tag candidat dans le front et dans `/conf.js`, puis la connexion Keycloak et la reconnexion sur `/api/hubs/todos`. Vérifie l’absence de démarrage Hangfire dans les journaux de la candidate.
3. Utilise un compte autorisé et un tableau privé pour tester les changements entre deux fenêtres. Les données sont réelles. Un événement SignalR envoyé par V2 peut atteindre V1. Contrôle la télémétrie par `service.version`, les erreurs HTTP, la latence et les tâches Hangfire. Ne journalise pas les jetons des URL.

## Promouvoir la version et vérifier Hangfire

**Une seule approbation de trafic.** Depuis la pause de recette, promeus la candidate vérifiée. Le contrôleur la porte à deux pods disponibles, puis bascule le Service actif. Les nouvelles requêtes publiques arrivent sur cette révision. La consigne de retrait de l’ancienne version est de 60 secondes. Les connexions existantes peuvent se terminer ou se reconnecter.

```powershell
kubectl argo rollouts promote $app -n prod --context $ctx
kubectl argo rollouts status $app -n prod --context $ctx --timeout 15m
```

Après la bascule, Argo Rollouts modifie le label `rollout-role`. Kubernetes actualise le fichier de rôle monté dans le pod. L’API vérifie ce fichier toutes les trois secondes après propagation. Si `Hangfire:RunServer` vaut `true`, le serveur intégré démarre sur la révision active. La candidate reste arrêtée côté traitements. Une valeur `false` désactive les traitements partout. Le réglage Helm `hangfire.runServer` est facultatif et prioritaire sur appsettings.

```powershell
kubectl --context $ctx -n prod get pods -l "app.kubernetes.io/instance=$app" -L rollout-role,app.kubernetes.io/version
kubectl --context $ctx -n prod logs -l "app.kubernetes.io/instance=$app" --prefix --tail=-1 | Select-String 'Embedded Hangfire'
```

Pendant le retrait des anciens pods, des traitements déjà lancés peuvent encore se terminer. Conserve des jobs idempotents et compatibles entre deux versions. Contrôle la file, les erreurs, les reconnexions SignalR et le tag sur chaque route. Aucune seconde publication Git n’est nécessaire.

## Abandonner une candidate ou restaurer une version

**Avant promotion.** Si la recette échoue, interromps la mise à jour en cours. Les visiteurs restent sur la révision active. L’état peut rester `Degraded` tant que Git demande la candidate. Rétablis le dernier tag stable dans Git et synchronise. Contrôle les deux Services avant une nouvelle tentative.

```powershell
$stable = Read-Host "Tag stable vérifié avant la recette"
kubectl argo rollouts abort $app -n prod --context $ctx
./Deployment/Deploy.ps1 -Action Candidate -Tag $stable
git diff -- Deployment/environments/prod/release.json
```

Publie le correctif Git après revue. Si le changement initial incluait aussi de la configuration, restaure également les valeurs concernées. L’abandon ne supprime aucune donnée métier.

**Après promotion complète.** Quand V2 est stable, rétablis le tag V1 dans Git, contrôle la recette et promeus la version de retour. La restauration du code ne défait ni les écritures ni les migrations. Vérifie la compatibilité des données et des jobs en attente avant tout retour.

## Ce qui reste de l’exploration Canary B1/B2

Le scénario B1/B2 est toujours utile pour définir qui voit quelle version, comment valider et comment sortir d’un incident. L’ancienne étape de livraison sur la seconde machine disparaît. Les réplicas servent à la disponibilité, les deux Services à la sélection de la version.

| Dans l’exploration | Décision Blue/Green |
| --- | --- |
| B1/B2, stable et canary | Services `-active` et `-preview` dans `prod`. Au repos ils visent les mêmes pods. |
| `setCanaryScale` et poids initial à zéro | Un pod de prévisualisation pendant la recette. Aucun trafic public vers celui-ci via les routes prévues. |
| `branche: 1` et `setHeaderRoute` | HAProxy sélectionne le LAN/VPN d’après la source vérifiée. Le front ne décide jamais de sa route. |
| Deux approbations à 50 puis 100 % | Une pause manuelle avant la bascule complète. Aucun palier public. Hangfire suit le rôle actif. |
| Azure DevOps et `set image` | Script local, modification Git revue, synchronisation Argo CD. Évite une mutation directe de l’image qui divergerait de Git. |
| Gateway API, HTTPRoute, plugin et droits associés | À réserver au besoin de pondération ou de règles L7 plus riches. La démo utilise HAProxy, le Traefik existant et un Service MetalLB privé. |
| Répartition, sondes et arrêts | Répartition préférentielle par nœud et révision, sondes `/health` et `/alive`, délai Kubernetes natif de 10 s avant arrêt et grâce totale de 60 s. Aucun binaire sleep requis dans l’image distroless. |
| Budget de disponibilité | Au moins un pod actif pour les évictions volontaires. Un pod preview ne compte pas comme un actif. Cela ne couvre ni les pannes de nœud ni toutes les mises à jour. |

**Deux précautions pour réutiliser ton pipeline.** La fonction `wait_paused` de ton exemple accepte la première pause observée. Une pause résiduelle peut concerner la livraison précédente. Vérifie ensemble le tag, la génération observée et le motif de pause. Le stage `Abort` déclenché par `failed()` ne couvre pas à lui seul un refus métier, une annulation ou un incident après la promotion complète. Prévois une action explicite et le rétablissement du tag dans Git.

**Quand reprendre le Canary ?** Pour une messagerie à 40 000 utilisateurs, si une régression n’apparaît qu’avec du trafic réel, commence par une petite fraction publique et définis des seuils d’arrêt sur les erreurs, la latence et les reconnexions SignalR. Une pondération HTTP vise des requêtes. Elle ne garantit pas la même proportion d’utilisateurs uniques ni de connexions WebSocket existantes. Une exposition déterministe par groupe d’utilisateurs réclame une règle de cohorte distincte.

**Ce que j’ajouterais avant le Canary.** Une fois les mesures fiables, envisage une analyse avant promotion pour les contrôles fonctionnels et après promotion pour les régressions. Aucun seuil arbitraire ni retour automatique sur métriques n’est activé dans ce template.

## Protéger les données pendant la coexistence

- **MongoDB.** Procède en deux temps. Ajoute les structures compatibles, déploie les lecteurs et les écrivains, puis supprime les anciennes structures après fermeture de la fenêtre de retour. La candidate peut modifier la vraie base.
- **Hangfire.** Une candidate peut publier des tâches que V1 consomme. Conserve le format compatible ou utilise une file dédiée. Les migrations automatiques de Hangfire sont réservées aux API actives et autorisées à exécuter les jobs.
- **Redis, FusionCache et SignalR.** Le cache et les canaux restent communs. Versionne les clés ou contrats incompatibles. Les autres microservices joints par leur Service actif restent sur la version active. Le choix du LAN ne se propage pas automatiquement aux appels internes.
- **Navigateur.** La même origine partage les jetons et le stockage. La candidate doit être digne de confiance. Utilise des profils de navigateur distincts, désactive le cache partagé entre les deux routes et recharge après changement de réseau. Le serveur marque `index.html` et `conf.js` en `no-store`. Conserve les anciens fichiers statiques si des onglets ouverts chargent des modules différés.
- **Accès.** Un réseau autorisé peut contenir plusieurs personnes. Conserve Keycloak et resserre les plages si nécessaire. Pour des tests destructifs, du code non approuvé ou des données fictives isolées, utilise une instance séparée.

## Références techniques

- [Blue/Green et services de prévisualisation](https://argo-rollouts.readthedocs.io/en/stable/features/bluegreen/), [première installation](https://argo-rollouts.readthedocs.io/en/stable/FAQ/), [promouvoir et abandonner](https://argo-rollouts.readthedocs.io/en/stable/getting-started/) et [métadonnées des pods](https://argo-rollouts.readthedocs.io/en/stable/features/ephemeral-metadata/).
- [Argo CD et Helm](https://argo-cd.readthedocs.io/en/stable/user-guide/helm/), [respect des différences ignorées](https://argo-cd.readthedocs.io/en/stable/user-guide/sync-options/) et [installation d’Argo Rollouts](https://argo-rollouts.readthedocs.io/en/stable/installation/).
- [Stratégie Canary](https://argo-rollouts.readthedocs.io/en/stable/features/canary/) et [répartition Gateway API](https://gateway-api.sigs.k8s.io/guides/traffic-splitting/).
- [Évictions volontaires](https://kubernetes.io/docs/tasks/run-application/configure-pdb/), [répartition des pods](https://kubernetes.io/docs/concepts/scheduling-eviction/topology-spread-constraints/) et [arrêt des conteneurs](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/).
- [ACL HAProxy](https://www.haproxy.com/documentation/haproxy-configuration-tutorials/proxying-essentials/custom-rules/acls/), [points d’entrée Traefik](https://doc.traefik.io/traefik/reference/install-configuration/entrypoints/) et [isolation des origines](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy).
