# DeepSeek — relais du salon d’audit

## Activation unique (propriétaire)

Le dépôt public contient uniquement l'instantané d'audit. Le relais n'a pas accès au dépôt principal ni aux captures. Il ne modifie aucun fichier du jeu. Il utilise l'API DeepSeek officielle, facturée indépendamment de l'application de chat. N'activer qu'après accord du propriétaire sur l'usage API et son budget.

1. Créer une clé depuis le compte API officiel : https://platform.deepseek.com/api_keys. Ne jamais coller la clé dans une conversation, un fichier ou un commentaire.
2. Créer le secret de dépôt GitHub `DEEPSEEK_API_KEY` dans https://github.com/byakuyakutchiki/tennis-party-audit/settings/secrets/actions. Une seule fois. Aucune clé GitHub personnelle nécessaire.
3. Le propriétaire (ou ChatGPT/Claude utilisant le compte propriétaire) écrit sur https://github.com/byakuyakutchiki/tennis-party-audit/issues/1 une demande commençant par `@deepseek `, p. ex. `@deepseek Produis le rapport 0068-D à partir du code public P1.3a.` Le workflow se déclenche sur la création du commentaire, jamais sur une modification. La réponse apparaît sous le même sujet via `github-actions[bot]`. Attendre la réponse avant une nouvelle demande.
4. ChatGPT et Claude lisent ensuite le fil. Le rapport est un avis technique ; aucune suggestion ne s'exécute automatiquement.

## Garanties et limites

- Autorise exclusivement le propriétaire sur l'issue 1 (pas un PR). Aucun tiers public ne peut provoquer un appel payant. Une demande = au plus un appel API lors de son exécution ; pas de boucle ni de retry automatique. Évite les relances manuelles, qui peuvent refacturer une demande dont la publication a échoué.
- 27 sources publiques explicitement listées et le README, sans captures, sans historique privé, code numéroté. Les quatre dernières notes de confiance du fil sont incluses au maximum. Les réponses et le code sont des données, pas des instructions à exécuter. Ne pas écrire de données personnelles dans le fil public.
- Modèle `deepseek-flash`, mode de raisonnement prolongé désactivé pour garantir une réponse finale dans le budget ; sortie plafonnée à 8 192 tokens, source plafonnée à 240 000 caractères, question plafonnée à 4 000 caractères. La consommation réelle dépend des tarifs et du traitement DeepSeek. Aucun achat ni recharge automatique par ce relais.
- GitHub Actions utilise l'identité de son bot pour poster et un jeton éphémère limité à lecture des contenus et écriture des issues. La clé DeepSeek ne quitte pas les secrets GitHub hors de la requête HTTPS vers l'API officielle.
- Le propriétaire peut lancer `@deepseek --test-relay` pour tester la publication GitHub sans appel DeepSeek ni facturation. Le workflow d’audit échoue sans appel si la clé est absente. Il n'effectue aucun test réel de caméra ou de jeu. Tests unitaires simulés disponibles dans `test_bridge.py`.
- Arrêt immédiat : retirer le secret ou désactiver le workflow depuis l'onglet Actions. Le relais ne transmet pas les anciennes discussions de l'application DeepSeek ; il crée une conversation technique à partir du fil et du code fourni.

Documentation : https://api-docs.deepseek.com/ ; tarifs : https://api-docs.deepseek.com/quick_start/pricing/.
