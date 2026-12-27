# Super administrateur

Le titre de super admin est porté par le compte (`utilisateur.super_admin`), pas par un rôle. Il donne la gestion des comptes et des droits. Il ne donne aucun accès aux agents, aux attestations ou aux statistiques : cela passe toujours par un rôle.

## Qui peut faire quoi

| Action | Utilisateur avec permissions | Super admin | Principal |
|---|---|---|---|
| Inviter, sans donner de droits | Oui | Oui | Oui |
| Inviter en donnant un rôle ou un groupe | Non | Oui | Oui |
| Changer le nom ou la photo, désactiver un compte ordinaire | Oui | Oui | Oui |
| Changer l'e-mail d'un compte qui a des droits, ou le réactiver | Non | Oui | Oui |
| Gérer les rôles, les groupes, leurs membres et les droits | Non | Oui | Oui |
| Agir sur le compte d'un autre super admin | Non | Non | Oui |
| Nommer ou retirer un super admin, transmettre le titre de principal | Non | Non | Oui |

- Un super admin peut changer son propre nom et ses propres droits, pas son adresse e-mail.
- Il y a un seul principal, toujours actif : la base le garantit (index unique et contrainte). Il ne peut être ni désactivé ni retiré, seulement remplacé par une transmission.
- Pour être nommée, une personne doit avoir un compte actif et s'être déjà connectée (`premiere_connexion_le`).
- Nommer et transmettre demandent de saisir l'adresse e-mail de la personne ; le serveur la vérifie.
- Le journal garde les changements de titre, ainsi que les rôles et les groupes donnés ou retirés à une personne. Il ne garde pas les changements de permissions d'un rôle, ni les rôles d'un groupe.

## Mise en service

À faire dans cet ordre, sur une installation neuve comme sur une base existante :

1. Appliquer la migration `20261227090000_super_admin`.
2. Définir `SECURITE_ADMIN_EMAIL`, puis lancer `npm run seed:securite`. Ce compte devient le super admin principal.

Entre les deux, personne ne peut gérer les rôles et les droits. Les 11 permissions de gestion des rôles et des groupes sont supprimées : les rôles qui les avaient les perdent.

## Si le principal n'est plus joignable

Définir `SECURITE_ADMIN_EMAIL` avec l'adresse du nouveau principal, puis lancer :

```
npm run seed:securite -- --reprendre-principal
```

L'ancien principal devient super admin simple.

## Routes

| Méthode | Chemin | Corps |
|---|---|---|
| `POST` | `/utilisateurs/:id/super-admin/nommer` | `{ "email": "…" }` |
| `POST` | `/utilisateurs/:id/super-admin/retirer` | aucun |
| `POST` | `/utilisateurs/:id/super-admin/transmettre` | `{ "email": "…" }` |

`/auth/me` et `/utilisateurs` renvoient `superAdmin` (`PRINCIPAL`, `SIMPLE` ou `null`). `/utilisateurs` renvoie aussi `premiereConnexionLe`.

## Écrans

Tout se passe dans « Utilisateurs et droits » (`memoire-fd`, `src/features/access-control`).

- `application/accountRules.ts` reprend les règles ci-dessus pour griser ou verrouiller. Le serveur les vérifie toujours.
- Nommer et transmettre demandent deux étapes : ce qui change, puis l'adresse de la personne à saisir. Retirer n'en demande qu'une.
- « Sans droits » liste les comptes actifs sans rôle, sans groupe et sans titre.
- Une personne sans titre voit les rôles et les groupes en lecture seule.
- Esquisses : `memoire-fd/docs/super-admin/esquisses`.
