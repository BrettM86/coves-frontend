# Changelog

## Unreleased

## v0.1.0

2026-12-31 · First web milestone

- On supported instances, save posts and comments privately and find them on your profile. Bookmarks appear immediately while the library syncs across clients.
- Search across Coves from the redesigned navigation. Open feed cards with a click or select text without navigating away.
- Instance administrators can manage server bans by hostname.
- Production builds record their source revision in the Docker image labels.

### Upgrade and rollback

Deploy the AppView first. [Coves AppView 73912564](https://github.com/BrettM86/coves/commit/739125646d95948c2d5e6ebded6cb4b8bbe75ffe) supports both features.

- The base AppView production Compose file disables Saves authorization. Save buttons can still prompt users to sign in, but signing in cannot enable Saves until the operator configures Spaces and enables authorization. Users need a Spaces-capable PDS and may need to sign in again to grant access. The client reads `social.coves.actor.getSaved` and writes through `social.coves.feed.bookmark.create` and `social.coves.feed.bookmark.delete`.
- Server-ban administration requires `social.coves.actor.getViewerAuthority` and the `social.coves.moderation` methods `listServerBans`, `previewServerBan`, `banServer` and `unbanServer`. Older AppViews without these methods cannot provide this page.

Saves and server bans require no new web environment variables or web database migrations. For a new installation, set `ORIGIN` and `PUBLIC_INSTANCE_URL` and configure `ADDRESS_HEADER` behind a trusted proxy as described in [the environment guide](docs/ENVIRONMENT.md).

You can roll back to the previous web image without reverting the AppView. Older clients cannot display bookmarks, but rolling back the web client does not delete them.
