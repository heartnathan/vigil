# Vigil subscription repository

A repository is a single `index.json` served over HTTPS:

```json
{
  "name": "My repo",
  "version": 1,
  "templates": [
    { "id": "acme", "name": "ACME Cloud", "kind": "statuspage", "url": "https://status.acme.dev", "page": "monitors" },
    { "id": "my-json", "name": "My JSON", "kind": "json", "url_hint": "https://…/health.json",
      "descriptor": { "items": "$.services", "key": "id", "name": "name", "status": "state", "latency": "ping",
                      "status_map": { "green": 1, "yellow": 4, "red": 0 } } },
    { "file": "templates/big-one.json" }
  ]
}
```

- `kind`: `uptime-kuma`, `vigil`, `statuspage`, or `json`.
- `url` makes a ready-to-add template; `url_hint` asks the admin for a URL instead.
- `page`: `monitors` (default) or `ai` — where the components appear.
- `include`: optional comma list of component names to keep.
- `file`: a template stored in its own JSON file, resolved relative to `index.json`.

## JSON descriptor

| key | meaning |
| --- | --- |
| `url` | optional override of the endpoint |
| `items` | path to the array (or object map) of components: `$.data.services` |
| `key`, `name`, `status`, `latency`, `message` | paths inside each item |
| `status_map` | extra value → status mapping (0 down, 1 up, 2 pending, 3 maintenance, 4 degraded) |

Words such as `up`, `ok`, `operational`, `degraded_performance`, `partial_outage`, `major_outage`, `under_maintenance`, `true`/`false` are mapped automatically.

Add a third-party repository in **Admin → Repositories** with the URL of its `index.json`.
