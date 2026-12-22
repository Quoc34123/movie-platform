# Admin media deletion

This collection contains a destructive request. It is deliberately separated from the read-only media-library collection so inventory checks never remove media.

Set `base_url`, `media_asset_id`, and a short-lived `media_access` administrator bearer token. Obtain a fresh CSRF token and cookie into `media_csrf` and `media_csrf_cookie` before running the request.

Running it immediately revokes playback and queues source and HLS object deletion. Movie metadata remains. Use only when you intend to remove the selected asset.
