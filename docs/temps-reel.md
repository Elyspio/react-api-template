# Synchroniser une messagerie .NET 11 et React à 40 000 utilisateurs actifs

Note de conception du 11 décembre 2026. Les scénarios chiffrés sont des calculs de dimensionnement, sans mesure de charge sur ce dépôt.

## Implémentation du 12 décembre 2026

Pour les petites listes de tâches, le [template](forgejo-kubernetes.md) utilise SignalR avec invalidation ciblée et relecture HTTP. La stratégie hybride ci-dessous vise une messagerie à plus grand volume. Elle reste à mesurer.

## Choix proposé

Garder **SignalR**, privilégier WebSocket avec négociation, écrire par HTTP et fournir un point de lecture incrémentale. Pousser le message prêt à afficher dans la conversation ouverte. Pour une conversation fermée, pousser seulement le changement de résumé ou de compteur à l'utilisateur concerné. Sur reconnexion ou trou de séquence, relire les changements depuis le dernier curseur confirmé.

Le critère décisif est le nombre de connexions qui doivent effectivement recevoir chaque message. Quarante mille utilisateurs actifs sur une journée, quarante mille connexions simultanées et quarante mille membres d'un même canal produisent des charges très différentes.

## Transport entre le navigateur et .NET

| Option | Sens et API | Forces | Coûts et points de vigilance |
| --- | --- | --- | --- |
| [SignalR](https://learn.microsoft.com/en-us/aspnet/core/signalr/configuration?view=aspnetcore-11.0) | Hub, appels dans les deux sens, groupes, utilisateurs. WebSocket, SSE ou long polling suivant négociation | Clients .NET et TypeScript, JSON ou MessagePack avec les transports compatibles, reconnexion configurable | Protocole supplémentaire, coordination des pods. Un groupe ne tient pas lieu de contrôle d'accès |
| WebSocket natif | Duplex, texte ou binaire | Format personnalisé et contrôle du protocole. Intéressant pour un protocole existant ou après mesure d'un coût spécifique | Écrire et maintenir abonnement, heartbeat, limites de file, reprise, compatibilité, diffusion entre pods et contrôle des accès |
| [SSE ASP.NET Core](https://learn.microsoft.com/dotnet/api/microsoft.aspnetcore.http.typedresults.serversentevents) | Flux HTTP serveur vers client, TypedResults.ServerSentEvents, commandes en HTTP | Excellent pour suivi d'export, journal, compteurs, écran de supervision. [EventSource](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) reconnecte et transporte Last-Event-ID quand des IDs sont fournis | Texte, désactiver la mise en tampon du proxy, préférer HTTP/2 pour plusieurs onglets. EventSource natif n'accepte pas un en-tête Authorization arbitraire. Prévoir cookie adapté ou client fetch avec reprise |
| Long polling | GET en attente puis nouvelle requête | Solution de repli quand les connexions persistantes échouent | Coût HTTP et réouvertures sous charge |
| Polling périodique | GET conditionnel, ETag ou curseur | Simple pour des données rarement consultées et une tolérance de plusieurs secondes | 40 000 clients toutes les 5 secondes donnent 8 000 requêtes/s même à vide. Un 304 économise le corps, pas la requête |

SignalR peut déjà utiliser WebSocket. Enlever SignalR ne supprime ni les connexions ni la diffusion à chaque destinataire. SSE convient aussi à une messagerie où toutes les commandes passent par HTTP. La présence, les accusés de lecture et les indicateurs de frappe rendent ici le duplex pratique.

## Trois stratégies de rafraîchissement

| Stratégie | Exemple | À privilégier quand… |
| --- | --- | --- |
| Invalidation | ConversationChanged(id, lastSeq), puis GET incrémental | La vue est complexe, rarement ouverte, ou nécessite une nouvelle autorisation. Fusionner les invalidations concurrentes |
| Donnée complète | MessageCreated(id, seq, message) | Le message est compact, déjà autorisé et presque tous les abonnés veulent l'afficher. Ne pas envoyer les pièces jointes binaires |
| Hybride | Message aux lecteurs, résumé aux autres, rattrapage si besoin | Plusieurs écrans, appareils ou très grands groupes. C'est le choix proposé ici |

**Exemple calculé** avec 100 messages/s, 20 connexions autorisées par message, dont 5 sur la conversation. Hypothèses de 1 000 octets par message et 100 par résumé, hors HTTP, TLS et enveloppes.

| Politique | Débit utile initial | Lectures HTTP supplémentaires |
| --- | ---: | ---: |
| Invalidation puis lecture par tous | 0,20 Mo/s + 2 Mo/s de réponses | 2 000/s |
| Message complet aux 20 | 2 Mo/s | 0 en régime nominal |
| Message à 5 et résumé à 15 | 0,65 Mo/s | 0 immédiate, rattrapage à l'ouverture |

Un seul canal diffusant 10 messages/s à 40 000 connexions représente 400 000 livraisons/s, soit 400 Mo/s à 1 000 octets par message avant surcoûts. Il faut alors tester le regroupement sur de courtes fenêtres, limiter les abonnements aux vues visibles et coalescer les compteurs. La compression ou MessagePack se décident sur des mesures de CPU et d'octets. Un message privé reste ciblé quelle que soit la taille de l'installation.

## Du commit MongoDB à l'écran

1. Le client envoie POST /conversations/{id}/messages avec un clientMessageId stable sur les tentatives. L'API vérifie identité, appartenance et droit d'envoi. Un index unique sur la conversation, l'auteur et cette clé empêche un doublon lors d'un retry.
2. Enregistrer durablement le message et l'intention de diffusion avant l'émission. Pour plusieurs documents, utiliser une transaction en replica set. Une autre voie est de consommer les [Change Streams MongoDB](https://www.mongodb.com/docs/manual/changeStreams/) sur replica set ou cluster shardé. Persister le resume token après traitement et prévoir une reconstruction s'il sort de la fenêtre de l'oplog. Un événement de stockage brut ne doit jamais partir tel quel au navigateur.
3. Un relais prend le travail, le convertit en DTO autorisé et appelle IHubContext. Avec plusieurs relais, répartir le travail ou dédupliquer. Ouvrir le même Change Stream sur tous les pods puis republier chacun sur le même backplane multiplierait les livraisons.
4. Adresser un groupe par conversation ouverte et une notification de résumé via l'identité utilisateur. Contrôler chaque abonnement côté serveur. Si l'on envoie le résumé à tous les appareils d'un membre, ignorer le résumé déjà couvert côté lecteur et inclure ce trafic dans le budget. La séparation stricte du tableau suppose des audiences disjointes.
5. Pour une conversation ouverte, appliquer les changements dans TanStack Query. Pour une vue inactive, marquer la requête périmée sans la relancer immédiatement. Zustand conserve les préférences locales. Le cache FusionCache accélère des lectures côté serveur, il n'entretient aucune connexion navigateur.

### Contrat de reprise

```json
{
  "kind": "message.created.v1",
  "eventId": "evt_89",
  "conversationId": "c_12",
  "seq": 418,
  "clientMessageId": "draft_78",
  "message": { "id": "m_402", "revision": 1, "text": "Bonjour" }
}
```

La séquence concerne les **mutations** visibles de la conversation, y compris modifications et suppressions. Un horodatage ou un GUID ne suffit pas à détecter une perte. Pour une suite contiguë, réserver et valider le numéro avec l'événement dans la transaction. Si des événements invisibles créent des trous légitimes, utiliser un curseur opaque fourni par le serveur ou une séquence propre à la projection. Une conversation très active peut rendre le compteur central coûteux.

| État local | Action |
| --- | --- |
| Dernier numéro 417, réception de 418 | Appliquer une fois par id et révision, avancer à 418. Réconcilier la ligne optimiste avec clientMessageId, y compris si le push précède la réponse HTTP |
| Réception de 418 à nouveau | Ignorer. Éviter les incréments aveugles des compteurs, préférer une valeur versionnée |
| Réception de 420 avant 419 | Garder 420 dans une file bornée. Lancer une seule lecture GET /conversations/c_12/changes?after=418 pour cette conversation. Appliquer les changements ordonnés et éliminer les doublons |
| Curseur trop ancien ou file pleine | Remplacer la vue par un instantané paginé portant un nouveau curseur. Les suppressions doivent aussi être représentées pendant la fenêtre de reprise |
| Droits révoqués | Retirer les connexions du groupe, arrêter la diffusion, annuler les requêtes et purger les données du cache. Revalider chaque lecture HTTP |

Au chargement, s'abonner et mettre les événements en attente, puis lire un instantané cohérent portant son curseur. Rejouer uniquement ce qui est plus récent. Une lecture suivie d'un abonnement sans rattrapage laisse une fenêtre de perte. Après reconnexion, renouveler les autorisations et abonnements puis rattraper **même sans nouvel événement**. Un dernier message perdu ne crée aucun trou observable tant que personne ne reparle. Comparer les curseurs au retour au premier plan et périodiquement avec dispersion.

### Intégration React

- Une connexion par session active dans un provider. Désabonner les handlers et arrêter la connexion au démontage ou au changement d'identité. Effacer les requêtes privées à la déconnexion et inclure l'identité dans les clés privées.
- Centraliser les clés de conversation. Mettre à jour immuablement la page récente par setQueryData, sans écraser les autres pages ni ressusciter une suppression. Ignorer une réponse HTTP tardive plus ancienne que le curseur courant.
- Pour les vues fermées, utiliser invalidateQueries avec refetchType réglé sur none. Pour une conversation ouverte, regrouper les rattrapages en cours. Ne pas invalider toutes les conversations à chaque frappe.
- Traiter frappe et présence en données éphémères avec expiration. Conserver les messages et les accusés de lecture significatifs dans le stockage durable.

## Kubernetes, Redis et exploitation

Suivre les [règles de déploiement SignalR](https://learn.microsoft.com/en-us/aspnet/core/signalr/scale?view=aspnetcore-11.0). Avec plusieurs pods et la négociation, configurer l'affinité de session à l'ingress, même avec Redis. L'exception WebSocket seul avec skipNegotiation impose ce transport sur tous les clients et supprime le repli. Un service SignalR géré peut déporter les connexions si l'environnement le permet.

- **Deux backplanes distincts**. Garder FusionCache L1 + Redis L2 + invalidation. Pour SignalR, ajouter son propre backplane Redis et un préfixe par application et environnement. Un même serveur peut convenir au départ après mesure. Isoler les instances si les pics de diffusion dégradent le cache. [Redis Pub/Sub](https://redis.io/docs/latest/develop/pubsub/) ne rejoue pas les pertes.
- **Ingress et pods**. Valider Upgrade, délais d'inactivité supérieurs aux heartbeats, drainage des pods et reconnexions avec dispersion. La reconnexion avec état de SignalR offre une fenêtre bornée, sans remplacer le journal métier. Prévoir une boucle de reprise du démarrage initial.
- **Identité**. Employer un identifiant stable tenant + issuer + subject. Renouveler les jetons, gérer l'expiration et masquer les paramètres sensibles dans les logs des proxies. Ne pas diffuser le texte des messages dans les traces.
- **Saturation**. Borner les files par connexion. Abandonner d'abord la frappe, fusionner les résumés, puis imposer une resynchronisation aux clients lents. Suivre connexions par pod, mémoire, descripteurs, CPU, débit réseau, latence Redis et retard du relais. Un HPA ne redistribue pas automatiquement les sockets ouvertes.

## Essai à mener avant de dimensionner

Monter par paliers de 1 000, 10 000 puis 40 000 connexions avec plusieurs générateurs parlant réellement SignalR. Tester séparément conversations privées, groupes moyens et canal chaud. Simuler des onglets multiples, 1 % de clients lents, suppression de pod, indisponibilité Redis et reconnexion de 10 000 clients. Vérifier la convergence finale par comparaison des identifiants, révisions et suppressions avec la base, et zéro livraison hors droits.

Mesurer p50, p95 et p99 du commit à l'affichage, requêtes de rattrapage par seconde, pertes récupérées, doublons visibles et coût par millier de connexions. Avec Elyspio.Utils.Telemetry, relier la trace d'écriture à celle de diffusion et échantillonner des accusés applicatifs côté navigateur. Un SendAsync terminé ne mesure pas l'affichage. Fixer ensuite les objectifs de latence et la marge de perte d'un pod avec l'équipe.
