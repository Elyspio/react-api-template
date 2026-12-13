# Du dépôt applicatif au cluster K3s

> Archive. Le [guide Blue/Green](helm-manuel.md) décrit le fonctionnement actuel.

Décision du 12 décembre 2026. La CI applicative compile, teste et prépare une image. Le dépôt d'infrastructure Elylan conserve les identités SOPS/age, les droits Kubernetes et la décision de déployer. Aucune publication ou modification de cluster ne se produit pendant un test local.

## Ce que l’on garde

| Convention observée dans le dépôt d’infrastructure | Application au template |
| --- | --- |
| Runner Forgejo `infra` sous Podman rootless sans capacités Linux | Outils préinstallés dans une image de job. MongoDB et Redis éphémères en services, aucun montage de socket Docker |
| Registre privé et autorité Elylan | Certificat public et Helm copiés depuis l’image infra épinglée. Comptes distincts pour lecture et publication |
| Charts Helm, namespace `apps`, contexte `forgejo-apps` | Déploiement d’une image commune à l’API et à la SPA, avec configuration à l’exécution |
| HAProxy, Traefik `websecure`, Keycloak | Un nom DNS dédié à la racine, HTTPS et cookie d’affinité. Keycloak gère l’OIDC dans la SPA et l’API valide les JWT |
| MongoDB, Redis et télémétrie hors du chart applicatif | Réutilisation des services existants. Une base Mongo propre à chaque application et environnement, préfixes Redis par release |

Conserver le déploiement manuel contrôlé tant que le nombre d’applications est faible. Si les écarts entre Git et le cluster deviennent fréquents, faire porter la promotion par une modification du tag dans Git et confier la réconciliation à Flux ou Argo CD. Éviter deux mécanismes concurrents qui modifieraient la même release.

## Activer Forgejo une fois

1. Sur un builder autorisé à lire le registre interne, construire [l’image CI](../Deployment/ci/Dockerfile) avec `docker build -t registry.elylan/elyspio/forgejo-ci-react-api:11.0.101-2 Deployment/ci`. La publier dans le registre privé, puis épingler son digest dans [le workflow](../.forgejo/workflows/application.yaml). Actualiser ensemble les versions de Playwright de l’image et du projet.
2. Configurer les secrets de lecture REGISTRY_USERNAME et REGISTRY_PASSWORD. Réserver REGISTRY_PUSH_USERNAME et REGISTRY_PUSH_PASSWORD au dépôt image de l’application et aux révisions approuvées. Protéger la branche et les workflows. N’exécuter aucun code externe non approuvé sur un runner de confiance. Voir la [sécurité Forgejo Actions](https://forgejo.org/docs/latest/admin/actions/security/).
3. Vérifier que le compte pwuser (UID 1001) peut écrire dans le volume de checkout et ses caches. Vérifier que le runner résout les services `mongo` et `redis` sur un réseau isolé par job. Le modèle de runner consulté force `network: bridge`. Si le DNS des services Podman échoue, utiliser un réseau de job avec DNS et alias, sans exposer de ports publics. Les URL TEST_MONGO_URL et TEST_REDIS_URL sont exclusivement réservées à des services jetables. En local, les tests utilisent Testcontainers par défaut.
4. Les PR et les pushs sur main/master lancent les vérifications. Le déclenchement manuel sur ces branches autorise ensuite la publication du tag SHA. Le [SDK .NET](https://learn.microsoft.com/en-us/dotnet/core/containers/sdk-publish) crée une archive locale sans démon. Après validation, regctl importe cette même archive dans le registre. La lecture du digest est obligatoire. Le SHA du commit identifie la révision, le SHA-256 du fichier contrôle son intégrité locale et le digest OCI identifie le manifeste publié.

Le [test de démarrage](../Deployment/ci/smoke.sh) lance le contenu publié en mode Production, vérifie la SPA, la configuration, les sondes et le refus d'une négociation anonyme. Il ne valide pas le login contre un vrai realm.

## Contrôler une livraison avec Trivy

Le [script de revue](../Deployment/ci/review.sh) analyse les dépendances et secrets du dépôt, le Dockerfile du runner, les ressources Helm rendues dans apps et [l’archive de production](https://trivy.dev/latest/docs/target/container_image/). La politique exige la détection des paquets système, du runtime .NET, de pnpm, des versions NuGet centralisées et des configurations Docker et Kubernetes. Une erreur du scanner, un système en fin de vie ou une couverture manquante font échouer le contrôle.

- **Bloquer** tout secret détecté et tout constat HIGH ou CRITICAL, même sans correctif. Corriger la cause et relancer. En cas de secret réel, le révoquer avant de nettoyer le dépôt.
- **Examiner** les autres constats dans review.json. Identifier le composant, son exposition, le responsable et l’échéance. Vérifier manuellement les droits, la provenance des images et la compatibilité des migrations. Un scan ne couvre pas la logique métier.
- **Conserver** pendant 14 jours dans les [artefacts Forgejo](https://forgejo.org/docs/latest/user/actions/advanced-features/) le rapport filtré, l’inventaire CycloneDX de l’image, la version de Trivy, l’empreinte de l’archive et ce guide. Les extraits de secrets restent dans un dossier temporaire détruit à la sortie. Si le scanner échoue, l’artefact peut être incomplet.
- **Promouvoir** le digest du registre dans `image.digest`. Ce champ est prioritaire sur `image.tag`. Si le workflow d’infrastructure surcharge uniquement le tag, retirer d’abord tout digest dans les valeurs, ou modifier le digest par PR. Un retour arrière doit aussi respecter le schéma Hangfire.

## Choisir Flux ou Argo CD

**Recommandation pour Elylan** — essayer Flux sur une seule application de test. L’existant associe Git privé, Helm, SOPS et age. Le pilotage par revue de PR reste proche de la pratique actuelle.

| Critère | Flux | Argo CD |
| --- | --- | --- |
| Forgejo | [Git générique](https://fluxcd.io/flux/installation/bootstrap/generic-git-server/) avec clé de lecture dédiée | Dépôt Git privé connecté à une Application, accès limité par AppProject |
| Helm | [HelmRelease](https://fluxcd.io/flux/components/helm/helmreleases/) pilote le cycle de vie Helm, la remédiation et la détection de dérive si activée | [Helm sert au rendu](https://argo-cd.readthedocs.io/en/stable/user-guide/helm/), Argo CD gère les ressources |
| Secrets | [Déchiffrement SOPS](https://fluxcd.io/flux/guides/mozilla-sops/) par Kustomization avec clé age dédiée | [Gestion côté cluster](https://argo-cd.readthedocs.io/en/stable/operator-manual/secret-management/) à privilégier, par exemple External Secrets et OpenBao |
| Exploitation | Statuts Kubernetes et CLI, peu de changements pour une équipe centrée sur Git | Interface de comparaison et de synchronisation, historique et délégation par projet |
| Décision | Premier choix pour conserver Helm et age | Préférer si plusieurs équipes veulent visualiser les écarts et piloter les mises en production depuis une interface |

### Essai réversible

1. Créer une release distincte dans un namespace de test avec son propre compte de service et sa base. Garder la production sur le workflow actuel. Le bootstrap des contrôleurs exige des droits différents de ceux du compte de réconciliation.
2. Relier le dépôt infra par une clé de lecture dédiée et vérifier l’autorité TLS interne ou la clé hôte SSH. Avec Flux, déclarer GitRepository, Kustomization puis HelmRelease. Transformer les valeurs SOPS actuelles en Secret Kubernetes chiffré consommé via valuesFrom ou existingSecret. Une surcharge Helm chiffrée ne devient pas automatiquement un objet Kubernetes.
3. Promouvoir par PR en changeant uniquement image.digest. Vérifier les sondes, le login, la notification entre deux pods et le retour à l’état souhaité après une modification contrôlée. Tester un retour au digest précédent par revert Git.
4. Si l’interface de revue est déterminante, répéter sur une release séparée avec Argo CD. Commencer en synchronisation manuelle puis évaluer [selfHeal et prune](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/) séparément. Comparer les temps de diagnostic et de restauration avec Flux.
5. Pour basculer une application, désactiver son ancien déploiement avant de confier la release au contrôleur choisi. Pour revenir au parcours manuel, suspendre la réconciliation avant toute reprise. Vérifier la politique de suppression des ressources avant de retirer un contrôleur.

## Activer une application dans le dépôt d’infrastructure

- Prendre [le chart](../Deployment/helm/Chart.yaml) comme base de `kubernetes/apps/<nom>`. Choisir une seule source de vérité pour le chart déployé. Adapter le référentiel d’image du workflow et les [valeurs Helm](../Deployment/helm/values.yaml). Le tag est obligatoire. Exemple de validation hors cluster : `helm template demo Deployment/helm -n apps --set-string image.tag=abc123`.
- Préparer le Secret référencé par existingSecret avec ConnectionStrings__MongoDB et ConnectionStrings__Redis. Conserver les valeurs sensibles sous SOPS côté infrastructure. Le chart ne crée pas de Secret en clair. Vérifier le secret de lecture regcred. Le certificat de l’autorité interne de l’image CI ne s’installe pas dans l’image applicative. Si l’émetteur utilise une CA privée, ajouter sa chaîne au magasin de confiance du runtime.
- Configurer le domaine, la terminaison TLS, le realm, le client public PKCE, l’audience de l’API, les origines et les URL de rappel /auth/callback et /auth/silent-callback. Les URL publiques Keycloak et l’issuer doivent correspondre. Éviter une seconde redirection oauth2-proxy sur les routes API et le hub. Ne pas mettre les chaînes de connexion dans conf.js, lisible par le navigateur.
- Ajouter la cible à la liste et au mapping de `scripts/Deploy-KubernetesChart.ps1`, puis aux choix et à la sélection du domaine apps de `.forgejo/workflows/deploy-kubernetes.yaml`. Le script actuel attend aussi `values.apps.sops.yaml`. La seule cible applicative mappée lors de la revue était gtnh-app. Lancer ensuite le workflow infra avec la cible et image_tag. Aucun kubeconfig n’est requis dans le dépôt applicatif.
- Conserver les contrôles RBAC positifs et négatifs, attendre la disponibilité du [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) puis vérifier le login et une notification entre deux sessions. Garder le tag précédent pour le retour arrière. Une restauration Helm ne restaure pas le schéma Hangfire. Sauvegarder la base et tester les migrations avant un changement de version.
- Le chart prévoit deux réplicas, un déploiement progressif, des sondes distinctes, un utilisateur non-root et 60 secondes de terminaison. Mesurer la mémoire et le nombre de connexions avant d’ajouter HPA ou PodDisruptionBudget. Tester la perte d’un pod et vérifier la dispersion sur les nœuds. Les ressources indiquées sont des valeurs initiales.

## Flux entrée et sortie

1. React négocie `/api/hubs/todos` avec le jeton OIDC puis appelle Subscribe. Le serveur attribue le groupe public et celui du sujet authentifié. Aucun identifiant arbitraire de destinataire n’est accepté.
2. Les créations, bascules et suppressions restent en HTTP. Après une réponse métier réussie, l’API publie BoardChanged avec public ou user. Aucun contenu de tâche ne circule dans l’événement. Les autres instances le reçoivent via le backplane Redis de SignalR, distinct du backplane FusionCache.
3. TanStack Query invalide uniquement la liste concernée. Après une reconnexion, le client se réabonne et relit les deux listes. Une coupure Redis seule peut perdre une notification. Une relecture au retour au premier plan ou une actualisation réconcilie la vue. Ce mécanisme ne fournit pas de journal durable.
4. Garder l’[affinité de session](https://learn.microsoft.com/en-us/aspnet/core/signalr/scale?view=aspnetcore-11.0) pour la négociation et le long polling, même avec Redis. Vérifier les délais WebSocket et le cookie sécurisé sur le trajet HAProxy → [Traefik](https://doc.traefik.io/traefik/reference/routing-configuration/kubernetes/ingress/) → API. Masquer access_token dans les journaux de toutes les couches, y compris les proxies. Le [client navigateur](https://learn.microsoft.com/en-us/aspnet/core/signalr/authn-and-authz?view=aspnetcore-11.0) peut le transmettre en query string.

## Hangfire

Un serveur par réplique API avec deux workers par défaut, donc quatre exécutions concurrentes pour deux pods hors déploiement progressif. Ajuster Hangfire__WorkerCount ou désactiver avec Hangfire__RunServer=false. Les travaux doivent tolérer les reprises. Utiliser IBackgroundJobClient dans un adaptateur d’entrée et appeler Core depuis la classe du job. Aucun job métier fictif ni dashboard public n’est activé.

[Hangfire.Mongo](https://github.com/gottscj/Hangfire.Mongo) utilise les collections hangfire de la base applicative, une stratégie de migration avec sauvegarde des collections et le polling pour fonctionner aussi sur MongoDB standalone. Le premier démarrage nécessite les droits de création de collections et d’index. Pour des tâches longues ou gourmandes, héberger le serveur dans une réplique dédiée partageant le même stockage, avec le serveur désactivé sur les pods Web.
