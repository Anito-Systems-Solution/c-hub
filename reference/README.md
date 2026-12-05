# Reference clones (read-only)

Pinned clones of the upstream projects we lift code from. They're gitignored. Never edit them: code we take gets copied into chub's own source tree, with its license notice.

| Repo | Pinned commit | Version | License |
|---|---|---|---|
| ai-memory | `cceb659` | 3.7.2 | MIT |
| graphify (branch `v8`) | `32836e2` | 0.9.126, AST cache schema 62 | Apache-2.0 (+ some MIT files; keep `NOTICE`) |
| floorplan | `94f81b4` | 0.11.0 | MIT (vendors elkjs under EPL-2.0) |

Re-create:

```sh
cd reference
git clone https://github.com/akitaonrails/ai-memory.git && git -C ai-memory checkout cceb659
git clone -b v8 https://github.com/Graphify-Labs/graphify.git && git -C graphify checkout 32836e2
git clone https://github.com/haydenschmitty/floorplan.git && git -C floorplan checkout 94f81b4
```

After changing a pin, run `node tests/facts/design-facts.test.mjs`. A failing check names the design section to re-verify.
