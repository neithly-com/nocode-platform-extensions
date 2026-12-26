# No:Code extensions

The official extensions of the no-code platform (ADR 0036 of `neithly-com/neithly-studio`). The
tool ships none: an instance imports each one from here, in **Extensions › Import an extension**,
with the repository `neithly-com/neithly-studio-extensions`.

| Folder                 | Type       | What it brings                                                              |
| ---------------------- | ---------- | --------------------------------------------------------------------------- |
| `app-kinds/fastapi/`   | `app-kind` | APIs in Python with FastAPI: the model, Python, uv and Pyright tools        |
| `app-kinds/django/`    | `app-kind` | APIs in Python with Django: the model, Python, uv and Pyright tools         |
| `app-kinds/go/`        | `app-kind` | APIs in Go with the standard library: the model, the Go toolchain and gopls |
| `modules/basic-auth/`  | `module`   | Sign in with an email and a password, to NestJS applications                |
| `modules/github-auth/` | `module`   | Sign in with GitHub (OAuth), to NestJS applications                         |
| `modules/permissions/` | `module`   | Roles of an application: Admin, a default role, one role per person         |
| `modules/scope/`       | `module`   | Which rows a person sees or changes: all, their group's, their own         |
| `modules/profiles/`    | `module`   | Business profiles on top of the roles: several per person, the role wins    |

## How an extension is made

One folder per extension, named by its `id` (the name after the owner in a manifest 2), in the
folder of its type, its type with an `s`: `app-kinds/` for the kinds of application, `modules/`
for the modules. In the import
dialog of the tool, the folder of FastAPI is `app-kinds/fastapi`.

- `extension.json`: `id`, `name`, `version`, `type`, then what its type needs. Its format is the
  schema `extensionSchema` of `@repo/app-kinds/extension` in the tool; an instance refuses one that
  does not follow it.
- `model/` (type `app-kind`): what "New application" writes in `apps/<name>`, with
  `{{APP_NAME}}`, `{{APP_PORT}}`, `{{PROJECT_NAME}}` and `{{PROJECT_TITLE}}` replaced. Its
  `package.json` names the kind: `"nocode": { "kind": "<id>" }`.

- A module (manifest 2, `"kind": "module"`, ADR 0051) adds code to the applications of a kind:
  `extension.json` with its `targets` and settings, its code (`*.table.ts`, `*.route.ts`,
  `*.provider.ts`… written with `@repo/extension-sdk`), and `plans/<key>.json`, one plan per
  combination of its boolean and choice settings (`registration=true`), which the tool applies in
  `packages/<name>` of the project. The CI checks that each plan is there and copies files that are.

## Licence

[BSD Zero Clause](LICENSE) (`0BSD`) for every file here: what an extension copies into a project is
the project's, to use, change and hand on, without naming anyone. An extension published from
another repository keeps its own licence.

## Releases

An instance imports the latest tag by default. Raise the `version` of each extension changed, then
tag the repository (`v1.0.0`, `v1.1.0`… for the repository as a whole).

## Tests

`scripts/contract.py <extension>` is the contract every `app-kind` keeps, in any language: it writes the
model, builds it, starts it as its `run.start` says and reads its admin API (`/admin/v1` revision 20,
closed then open, `/docs-json`). A new language passes it before anything else.

The tests of a module (`modules/*/src/**/*.test.ts`) run with `node --test`.
A provider is loaded there by `scripts/provider-stubs.ts`, which stands for the SDK and Drizzle.

`scripts/instantiate.sh <extension> <folder>` writes a model as the tool would; the CI then runs
its tests and its lint. For FastAPI and Django: `uv run pytest` and `uv run ruff check` in that folder. For Go: `go vet ./...`, `gofmt -l .`, `go test ./...` and `go build` there.

`scripts/language-server.py <extension>` starts the `languageServer` of an extension as the tool does and
expects it to report a mistake in a file of the model. The Go model carries `gopls` as a `tool` of its
`go.mod` (Go 1.24+), so `go tool gopls` runs the version its `go.sum` pins: Go publishes no gopls binary
to download. The first start builds it (about 20 seconds on a laptop); the build cache keeps it after.
