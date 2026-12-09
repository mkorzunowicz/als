# Machine learning in an app

Seed guide: `adopt` copies it to `docs/agents/ml.md` and prunes it against how the project uses models (inference only, fine-tuning, training; local or a hosted API). Keep the hazards the project can hit.

## Claims need an evaluation
- "Better", "faster", "more accurate" are claims about a number. Before changing a model, a prompt, preprocessing or thresholds, run the project's **eval set** and report the number before and after. No eval set yet → building a small one (inputs plus expected outputs, checked in) is the first task.
- One change per comparison; same eval set, same seed, same hardware class.

## Reproducibility
- Seeds fixed and logged for anything stochastic (training, sampling, data splits).
- Every model artifact is pinned: name, version or hash, where it came from, its licence. A model that "just downloads latest" is a moving dependency.
- Preprocessing used at inference is the same code used in training and evaluation, imported, not copied.

## Artifacts and data
- Model weights and datasets stay out of git (Git LFS, a release asset, or a download step with a checksum check). The repo holds the code and the manifest that names them.
- No user data in eval sets, logs or bug reports without the user's explicit consent; scrub inputs before logging.

## Running models in the app
- Inference runs off the UI thread: in Electron a `utilityProcess` or worker (see the Electron guide), never main or a renderer's main thread. Load the model once, reuse it, and report progress for anything over a second.
- Check what the user's machine has (CPU, GPU, memory) and fall back cleanly: a missing GPU is a slower path, not a crash. State the minimum hardware.
- Native inference runtimes (onnxruntime-node, llama.cpp bindings, PyTorch) are native modules: they need the Electron rebuild and `asarUnpack`. Pure WASM or WebGPU runtimes avoid that at some speed cost; say the trade-off when choosing.
- A Python sidecar (a spawned process) gets its own pinned environment, a health check, and a timeout; the app owns its lifecycle and kills it on quit.

## Hosted model APIs
- Keys in the OS keychain or the backend, never in the renderer bundle.
- Pin the model id; log tokens and cost per call; handle rate limits and timeouts with retries that back off.
- Treat model output as untrusted input: validate its shape before using it (see the TypeScript guide's edges).
