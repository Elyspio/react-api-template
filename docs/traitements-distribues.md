# Traitements .NET 11 et notifications sous Kubernetes

Note de décision du 11 décembre 2026 pour le template MongoDB, Aspire et Redis. Hypothèse de travail pour « Nifty » : [ntfy](https://docs.ntfy.sh/publish/), service de notifications par HTTP. Aucun de ces services supplémentaires n'est requis au démarrage du template.

## Décision du 12 décembre 2026

Le template embarque désormais Hangfire avec stockage MongoDB. Les options ci-dessous restent une comparaison pour les besoins futurs. Voir le [guide de déploiement](forgejo-kubernetes.md).

## Quel problème veut-on résoudre ?

| Déclencheur | Première solution | Motif pour évoluer |
| --- | --- | --- |
| À 3 h, purger les données expirées | Kubernetes CronJob et commande .NET à exécution unique | Horaires modifiables par les utilisateurs, calendriers complexes et rattrapage fin → Quartz |
| Après une modification, avertir mon téléphone | Intention persistée dans MongoDB puis envoi HTTP vers ntfy | Plusieurs applications consomment indépendamment le même événement → bus de messages |
| Lancer un export, consulter son échec, le relancer | Hangfire si le tableau de bord est central | Besoin de contrats entre services → Wolverine |
| Attendre une validation pendant dix jours, relancer, puis compenser une réservation | Temporal si l'enchaînement justifie une plateforme dédiée | Une seule échéance se traite aussi avec un champ dueAt et un scan indexé |
| Avertir les utilisateurs connectés | [SignalR et rattrapage HTTP](temps-reel.md) | La connexion du navigateur ne garantit aucune livraison hors ligne |

## Worker, Core et architecture en oignon

Core porte les cas d'usage et définit les interfaces dont il a besoin. Le projet Abstractions actuel contient leurs contrats. Web, une commande ponctuelle et un Worker sont trois manières d'appeler ces cas d'usage. La direction des dépendances reste la même.

```text
HTTP / Web ───────────┐
CronJob / commande ───┼──► Core ──► contrats de stockage et de notification
Worker / consommateur ┘                           ▲
                                        Mongo et HTTP ntfy
```

Exemple concret : Web appelle AjouterMessage. Le cas d'usage détermine les destinataires autorisés et demande au dépôt de stocker le message avec l'intention de notification. Une boucle appelle ensuite TraiterNotificationsEnAttente. Le service métier décide si l'envoi est toujours pertinent. L'adaptateur HTTP connaît le protocole ntfy. Le point d'entrée compose les dépendances, ouvre une portée d'injection par lot et transmet l'annulation.

- **Même processus** : héberger un [BackgroundService](https://learn.microsoft.com/en-us/dotnet/core/extensions/scoped-service) dans Web suffit au départ. Chaque pod exécute sa boucle. Un timer seul multiplie donc les exécutions. Une prise de bail atomique par travail permet plusieurs consommateurs.
- **Processus séparé** : extraire la boucle dans un Deployment si les pics d'envoi gênent la latence HTTP, si des secrets distincts sont nécessaires ou si le nombre de consommateurs doit varier indépendamment. Partager Core convient à deux hôtes du même service. Chaque microservice autonome reste propriétaire de son métier et de ses données.
- **Événementiel** : publier un fait passé, par exemple MessageCreated.v1, permet à plusieurs services de réagir. On peut aussi appeler Core de façon impérative depuis le Worker. Le choix du processus et le choix de communiquer par événements sont indépendants.

## Cinq options de traitement

| Outil | Unité de travail et reprise | Ce qu'il faut exploiter | Limite pour ce dépôt |
| --- | --- | --- | --- |
| [.NET Worker](https://learn.microsoft.com/en-us/dotnet/core/extensions/scoped-service) / [CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/) | Boucle annulable ou Job ponctuel. État de reprise à persister explicitement | Image existante avec une commande, Job ou Deployment | Une exécution planifiée peut manquer ou se répéter. Forbid limite les recouvrements du même CronJob uniquement |
| [Hangfire](https://docs.hangfire.io/en/latest/getting-started/) | Invocation .NET sérialisée, file persistée, reprises et dashboard | Serveurs de jobs, stockage compatible, droits d'accès au dashboard | Un renommage de méthode peut casser les tâches en attente. Tester les migrations du fournisseur Mongo, les délais de visibilité et les versions coexistantes |
| [Quartz.NET](https://www.quartz-scheduler.net/documentation/quartz-3.x/configuration/reference.html) | Job et déclencheurs séparés, calendriers, politique de retard par déclencheur | Pour le cluster AdoJobStore, base relationnelle partagée, identifiants de nœud distincts, horloges synchronisées | RAMJobStore ne coordonne pas les pods. Ajouter SQL seulement pour une expression cron serait coûteux |
| [Wolverine](https://wolverinefx.net/guide/durability/) | Gestionnaires de messages, files locales ou transport distant, inbox/outbox selon configuration | Stockage durable, contrats versionnés, reprise des messages en échec | [Wolverine.MongoDB](https://www.nuget.org/packages/Wolverine.MongoDB) est une extension distincte. Vérifier maintenance, versions et transaction effective incluant les écritures métier |
| [Temporal](https://docs.temporal.io/workflow-definition) | Historique du workflow rejoué pour reconstruire son état. Les [activités](https://docs.temporal.io/activities) réalisent les effets externes | Service Temporal géré ou auto-hébergé et workers applicatifs. Code déterministe, tests de rejeu et évolution des versions | Une activité peut être rejouée après un timeout. L'idempotence de l'appel externe reste nécessaire. Coût disproportionné pour un envoi isolé |

Pour une tâche de nuit, fixer explicitement le fuseau, le délai de démarrage accepté, la durée maximale et le comportement après une interruption de deux heures. Pour un export payé, enregistrer une clé métier unique avant le premier essai. Un verrou d'exécution concurrente ne protège pas contre un deuxième essai après un crash.

## Un premier chemin vers ntfy sans broker

1. Dans le même document MongoDB que la modification métier, écrire une intention compacte avec eventId, type, destination logique, version, attempts et nextAttemptAt. Cette variante convient à une petite liste bornée. Éviter les tableaux croissants, notamment pour les grandes conversations.
2. Pour une collection outbox séparée, insérer la donnée métier et l'événement **dans la même transaction** avec la même session Mongo. Prévoir un [replica set](https://www.mongodb.com/docs/manual/replication/) ou un cluster compatible. L'AppHost actuel ne configure pas explicitement cette topologie. La valider également dans Testcontainers avant de choisir cette variante.
3. Indexer le travail en attente par état et échéance. Réserver un élément par findOneAndUpdate conditionné à son éligibilité et retourner un jeton de bail. Reprendre les baux expirés. Exiger ce jeton pour acquitter ou reporter le travail afin qu'un ancien pod ne puisse pas écraser le résultat d'un nouveau.
4. Appeler ntfy par HTTPS avec identité dédiée, ACL par sujet et délai borné. Préférer un aperçu générique et un lien authentifié. Résoudre le sujet côté serveur. Un nom difficile à deviner ne remplace pas le contrôle d'accès.
5. Sur succès HTTP, marquer la livraison au service. Cela ne prouve pas la lecture sur le téléphone. Sur 429, respecter Retry-After si fourni. Sur timeout ou erreur 5xx, temporiser avec dispersion et budget d'essais. Isoler les erreurs permanentes et prévoir une relance manuelle avec le même eventId.

**Fenêtre de panne incontournable** : ntfy peut accepter le POST juste avant la mort du pod. La reprise peut alors envoyer deux notifications. Conserver une clé unique par événement, canal et destinataire côté consommateur. Sans déduplication contractuelle du destinataire HTTP, accepter de rares doublons ou les regrouper. Ne jamais annoncer une livraison exactement une fois.

Pour mutualiser entre applications, partager d'abord le contrat de notification et l'adaptateur. Extraire un service de notifications lorsque plusieurs applications doivent partager les préférences, les quotas, les modèles et les canaux. Chaque application publie alors une demande versionnée sans connaître le sujet ntfy ni les secrets de publication.

## Faut-il reprendre RabbitMQ ou introduire Kafka ?

| Transport | Sémantique utile | Quand je le retiendrais |
| --- | --- | --- |
| HTTP + outbox | Livraison ciblée, reprise dans la base existante | Un ou deux destinataires connus. Le producteur maintient l'état par destination |
| [RabbitMQ](https://www.rabbitmq.com/docs/confirms) | Routage vers des files, concurrence, confirmations producteur et acquittements consommateur distincts | Commandes, priorités et tâches distribuées. File par abonné indépendant, politique de rejet et file d'échec. Si le cluster est déjà exploité, le réutiliser |
| [NATS JetStream](https://docs.nats.io/nats-concepts/jetstream) | Sujets, flux persistés et consommateurs durables avec redélivrance | Premier essai de bus si l'exploitation de RabbitMQ pose problème. Mesurer aussi la réplication disque, la rétention et la reprise. Core NATS seul ne donne pas ces garanties |
| [Kafka](https://kafka.apache.org/22/getting-started/introduction/) | Journal conservé, offsets par groupe, ordre par partition | Rejouer des événements pour reconstruire une projection, alimenter plusieurs chaînes analytiques ou découpler de nombreux consommateurs. Clé conversationId pour l'ordre local, surveiller les partitions chaudes |
| [Redis Pub/Sub](https://redis.io/docs/latest/develop/pubsub/) | Diffusion éphémère, perte possible durant une déconnexion | Invalidation et diffusion instantanée. Garder FusionCache et son backplane séparés des messages métier durables |

Kafka ne rend pas atomiques une écriture MongoDB et un appel ntfy. Un groupe de consommateurs partage la charge, chaque groupe indépendant peut lire sa copie. Il faut dimensionner partitions, stockage, réplication, rétention, retard des groupes et procédure de rejeu. Un rejeu analytique ne doit jamais redéclencher les notifications historiques. **40 000 connexions navigateur ne constituent pas à elles seules un argument pour Kafka.**

## Exploitation et critères de décision

Conserver AddElyspioTelemetry et les intégrations MongoDB et Redis du dépôt. Le projet voisin fournit aussi une intégration MassTransit, sans garantir une instrumentation Wolverine ou Temporal. Propager traceparent dans l'enveloppe, tracer la tentative de livraison et corréler eventId dans les journaux. Éviter les identifiants individuels en étiquettes de métriques.

Sur Kubernetes, arrêter les nouvelles prises de bail au SIGTERM, borner la fin du lot et ajuster terminationGracePeriodSeconds. Faire varier les consommateurs selon l'âge du plus ancien message, le débit réel et la limite du fournisseur. Un scaler piloté seulement par le CPU réagit mal aux attentes HTTP.

Avant adoption, exécuter le même scénario avec deux pods, une centaine d'intentions et un faux serveur ntfy. Tuer un pod avant le POST, après acceptation puis avant acquittement. Injecter 429, panne réseau et redémarrage Mongo. Mesurer pertes, doublons, délai de reprise et temps nécessaire à l'opérateur pour relancer un seul échec. Un travail doit toujours être livré, encore en attente ou explicitement en échec. Ce protocole est proposé, il n'a pas été exécuté ici.
