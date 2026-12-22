# DCC Immobilier 360°

Site web de visites virtuelles avec un espace public et un espace d'administration. Frontend statique (HTML/CSS/JavaScript), visualisation panoramique Three.js et Supabase pour l'authentification, la base de données et le stockage des images.

## 1. Créer le service cloud

1. Le projet Supabase est déjà créé et l’application est préconfigurée avec son URL et sa clé publique.
2. Ouvrez **SQL Editor**, collez le contenu de `supabase.sql`, puis cliquez sur **Run**. Cette étape crée la table des biens, les règles de sécurité et le bucket de stockage des panoramas.
3. Dans **Authentication > Users**, cliquez sur **Add user** et créez votre utilisateur administrateur (e-mail + mot de passe). Désactivez les inscriptions publiques dans les paramètres d’authentification afin que personne d’autre ne puisse créer un compte.
4. La version fournie est déjà préconfigurée avec l’URL et la clé publique de votre projet Supabase. Si vous régénérez le projet, mettez à jour ces deux constantes dans `app.js`.

La clé `anon/public` est prévue pour être utilisée dans le navigateur avec les règles RLS. Ne mettez jamais une clé `service_role` dans `app.js`.

## 2. Tester en local

Depuis ce dossier, démarrez un serveur web local, par exemple :

```bash
python -m http.server 8080
```

Puis ouvrez http://localhost:8080. Le navigateur doit avoir accès à Internet pour charger Supabase, Three.js et les polices.

## 3. Mettre en ligne

Publiez les fichiers `index.html`, `style.css` et `app.js` sur un hébergeur statique (Netlify, Vercel, Cloudflare Pages ou hébergement web classique). Configurez ensuite le domaine ou sous-domaine souhaité, par exemple `360.dccimmobilier.re`.

Dans Supabase > Authentication > URL Configuration, ajoutez l'URL de production dans **Site URL** et **Redirect URLs**.

## 4. Utilisation

- Connectez-vous via **Espace administrateur**.
- Créez un bien et ajoutez des panoramas JPG/PNG/WebP exportés depuis la Ricoh THETA.
- Enregistrez puis cliquez sur **Publier** dans la liste des biens.
- La visite publique est accessible avec `https://votre-domaine/?tour=IDENTIFIANT_DU_BIEN`.

Les panoramas doivent idéalement être équirectangulaires (ratio 2:1). Le viewer permet de regarder autour de soi avec la souris ou le doigt et de zoomer avec la molette ou le geste de pincement selon le navigateur.

## Limites de cette première version

- L'administration permet de créer, modifier, publier et supprimer des biens, et d'ajouter/renommer/retirer les panoramas.
- La visite publique dispose de la navigation entre les panoramas via les boutons de pièces, mais pas encore de hotspots positionnés dans l'image.
- Le formulaire de contact et l'envoi de leads par e-mail ne sont pas encore connectés. Il faut configurer un service d'envoi (ou une fonction serveur) avant de présenter un formulaire comme opérationnel.
- La suppression d'un bien ne supprime pas automatiquement les fichiers déjà présents dans le stockage Supabase ; ceux-ci peuvent être nettoyés depuis Storage.
- Avant mise en production, testez les règles RLS, les comptes, les imports de gros panoramas et les liens publics sur mobile.
