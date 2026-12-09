# TypeScript

Seed guide: `adopt` copies it to `docs/agents/typescript.md` and prunes it against the project's `tsconfig` and lint setup. Keep only what the config does not already enforce.

## The compiler is a check
- `strict: true`, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` when the project can afford them. A typecheck is part of green; a new error is yours.
- One `tsconfig` per runtime when they differ (Electron main is Node, the renderer is DOM, a worker is neither): a DOM type in main code is a bug the split catches.

## Types at the edges
- Data crossing a boundary (IPC, files, network, a model's output, `JSON.parse`) is `unknown` until a validator (zod, valibot, a hand-written guard) has checked it. A cast (`as Foo`) at an edge is a lie the compiler repeats everywhere downstream.
- `any` and `@ts-ignore` only with a comment saying why and what would remove them; `@ts-expect-error` over `@ts-ignore`, so the suppression fails once it is no longer needed.

## Shapes
- Modes that exclude each other are one discriminated union (`{ kind: "idle" } | { kind: "loading" } | { kind: "error"; message }`), not several booleans; `switch` over `kind` with an exhaustive `never` default.
- Exported functions declare their return types; internal ones may infer.
- Prefer plain objects and functions to classes unless there is state with a lifecycle.

## Modules
- One concern per module; its exports are its interface. A file that imports from another feature's internals is crossing a seam: export it properly or move it.
- ES modules throughout; no default exports for anything imported by name in more than one place.

## Errors
- Throw `Error` subclasses (or return a result union) with a message that names what failed and the value; catch only where you can do something, and log with context once, at the top.
