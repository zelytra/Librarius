# Garage — backup storage for production

The production backups (pagivore.fr, [#59](https://github.com/zelytra/Librarius/issues/59))
go to a single-node [Garage](https://garagehq.deuxfleurs.fr/) on **zeserver**, an
S3-compatible store. MinIO was the first choice; it no longer publishes container images.

```text
histeria (pagivore CronJob, 02:15 UTC)
  ─▶ https://s3.zelytra.fr  (zeserver: Traefik + cert-manager, ingress.yaml)
  ─▶ 192.168.1.99:3900      (Garage in docker, S3 API bound to the LAN address only)
```

The two hosts are on different networks, so the backups cross the internet: always over
TLS, signed with a key that can reach the `pagivore-backups` bucket and nothing else, and
encrypted with gpg (AES-256) before they leave histeria.

## What runs on zeserver

| What | Where |
|---|---|
| Container | `garage`, `dxflrs/garage:v2.1.0`, `--network host`, `--restart unless-stopped` |
| Config | `~/garage/garage.toml` (holds the RPC secret and admin token — never in the repository) |
| Data | `~/garage/meta`, `~/garage/data` |
| Bucket | `pagivore-backups`, layout zone `home`, 20G |
| Key | `pagivore-backup` (read + write on that bucket), `~/garage/pagivore-backup.key` |
| Ingress | `infra/backup/garage/ingress.yaml`, namespace `garage`, `s3.zelytra.fr` |

`garage.toml`, with fresh secrets:

```toml
metadata_dir = "/var/lib/garage/meta"
data_dir = "/var/lib/garage/data"
db_engine = "sqlite"
replication_factor = 1

rpc_bind_addr = "127.0.0.1:3901"
rpc_secret = "<openssl rand -hex 32>"

[s3_api]
s3_region = "garage"
api_bind_addr = "192.168.1.99:3900"
root_domain = ".s3.zelytra.fr"

[admin]
api_bind_addr = "127.0.0.1:3903"
admin_token = "<openssl rand -base64 32>"
```

```bash
docker run -d --name garage --restart unless-stopped --network host \
  -v ~/garage/garage.toml:/etc/garage.toml:ro \
  -v ~/garage/meta:/var/lib/garage/meta -v ~/garage/data:/var/lib/garage/data \
  dxflrs/garage:v2.1.0
g() { docker exec garage /garage "$@"; }
g layout assign -z home -c 20G "$(g status | awk '/zeserver/ {print $1}')"
g layout apply --version 1
g bucket create pagivore-backups
g key create pagivore-backup                  # prints the key id and secret
g bucket allow --read --write pagivore-backups --key pagivore-backup
kubectl apply -f infra/backup/garage/ingress.yaml
```

The region is `garage`: Garage refuses a request signed for another one, so the chart's
`backup.s3.region` says the same.

## The encryption passphrase

It lives in the `pagivore-backup` Secret on histeria, and must also live **outside** it —
a lost host must not take the only means of reading its backups with it. Keep it in a
password manager.
