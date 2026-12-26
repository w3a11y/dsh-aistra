# Aistra local models

Aistra runs GGUF models on your own machine and offers them to DeepSeek Harness as ordinary models. It needs no other app: it manages its own copy of the llama.cpp engine.

## Use it

1. Open **Settings** > **Models** and choose **Run local model**, under **Add model provider**.
2. The panel lists the `.gguf` files in `~/Models` (any depth up to four folders). Split models (`-00001-of-0000N.gguf`) count as one model. Add other folders under **Model folders**, with **Browse…** or by pasting a folder or file path.
3. For each model, choose its **Context window**, **Reasoning** level and **Draft model** setting. The reasoning levels offered are the ones the model's own chat template accepts. The line below shows where the model will run and how much graphics and system memory it needs.
4. Choose **Load**. The model's card shows the progress. **Unload** frees the memory.
5. Open the model picker in a chat and choose the model under **Aistra (local)**. Sending a message to a model that is not loaded loads it first.

The panel also shows this computer: processor, memory size, type and speed, graphics card, and how much of each is in use.

## Model status in a session

In a session that runs on a local model, the **Aistra** entry below the message box, beside DSH's own turn and token readings, names what the model is doing: not loaded, loading, reading the prompt (with a progress bar), answering, or ready. Choose it to open **Aistra model status**, which shows as bars:

- how far the prompt has been read,
- how full the context window is, and the size at which the conversation is condensed,
- graphics memory in use, with the card's load and temperature,
- the share of the experts held on the graphics card,
- system memory in use, and the model's part of it.

It also shows the speed of the last answer, and offers **Unload** and, after a settings change, **Reload**.

The entry belongs to the session: it shows when a local model is chosen in the session's model picker (which includes the default model of a new session) or answered its latest message, and it is absent from sessions that run on another provider. Switching the model in the picker shows or hides it at once.

The same operations are available as a command and as the `local_model` agent tool:

| Command | Effect |
|---|---|
| `/aistra` | Show the loaded model, its placement, the last answer's speed, and the models found |
| `/aistra unload` | Stop the engine and free GPU and system memory |
| `/aistra rescan` | Look for new model files now |
| `/aistra add <folder>` | Search another folder for model files |
| `/aistra set` | List the settings; `/aistra set <name> <value>` changes one |

## What Aistra decides for you

- **Engine.** On first use Aistra downloads the pinned official llama.cpp build `b13712` from GitHub (about 630 MB for NVIDIA, 27 MB for CPU only) into `~/.dsh/aistra/runtime` and checks its SHA-256. When a new Aistra version pins a newer build, it downloads that one and removes the old; if the download fails, the installed engine keeps working.
- **Placement.** Aistra reads the model file to learn how much of it is dense weights and how much is mixture-of-experts weights, then asks the engine how much GPU memory is free.
  - Everything fits: the whole model runs on the GPU.
  - Only the dense part fits: dense layers run on the GPU, experts stay in system memory, and all remaining GPU memory becomes an expert cache (see [How the speed is reached](#how-the-speed-is-reached)).
  - Not even the dense part fits: llama.cpp splits layers itself.
- **Draft model (speculative decoding).** A draft model file (DFlash, DFlash2) placed anywhere under the model folders is paired with its model by name. In `auto` mode Aistra uses it only when the whole model runs on the GPU. When experts run from system memory, drafting measured slower, both with a draft model file and with the model's built-in draft head, so it stays off unless you choose it for that model.
- **Idle unload.** The engine stops after 20 idle minutes.
- **Prompt reading.** DSH's instructions and tool list are long (about 42,000 tokens with the default preset), and the model must read them before its first answer. The engine reads in the largest steps the graphics memory allows (4,096 tokens on an 8 GB card) from page-locked system memory. The panel shows the progress.
- **Prompt cache on disk.** What the model has read is written to `~/.dsh/aistra/cache` 30 seconds after the first answer, again when the conversation has doubled, and before an unload. After a reload, an idle unload or a DSH restart the model continues from it instead of reading again. A new conversation with the same preset reuses the shared beginning. The file takes about 60 MB for every 1,000 tokens and is skipped when the disk has less than that plus 3 GB free. Turn it off under **Advanced**.
- **Side requests.** DSH asks the model for a session title while the first prompt is still being read. That request runs in a second slot, so it does not wait and does not push the conversation out of memory.
- **Room for the answer.** An answer has no length cap of its own; it can use whatever the context window has left. Aistra keeps a part of the window free for it: one sixth, at most 16,384 tokens (10,922 at a 65,536-token window). A conversation that has grown past that point is reported to DSH as too long before the model starts writing, and so is an answer that fills the window while it is written. DSH then condenses the conversation with the same model and sends the request again, so the answer is not cut off. This uses DSH's compaction plugin, which the standard presets include; without it the request fails with a message that says what to do.

## How the speed is reached

A mixture-of-experts model uses only a few of its experts for each token. When the model is larger than the graphics memory, the speed depends on how many of the experts a token needs are already on the GPU. Aistra therefore gives the expert cache every megabyte it can:

- **The engine sizes the cache itself** (`--moe-cache-fit`): it measures free graphics memory after the model and the context are placed and takes the rest, less `vramMarginMiB`. The memory used for reading prompts holds cached experts while the model writes.
- **Compact context memory.** With `kvCache` at `auto`, the context is kept in 8-bit form whenever experts are in system memory. That halves its graphics memory, and the cache gets the difference.
- **Page-locked system memory.** The engine loads the experts into memory the GPU can read directly, so a missing expert is uploaded without a second copy. This needs the experts' size in free system memory; the engine falls back to mapped files when it is not there.
- **Every miss is uploaded.** An expert that is not in the cache is copied to the GPU, which then keeps it. The engine can instead let the CPU compute part of the misses (`expertCpuSharePercent`). On the test laptop that was faster only with a small cache while the laptop was cool, and slower or equal in every other case, so it is off by default.

**The context window is the setting that matters most.** Context memory and the expert cache share the graphics memory, so a smaller window leaves a larger cache. The model card shows what share of the experts fits at the chosen window.

Two things outside Aistra limit the speed on a laptop:

- **Heat.** A laptop GPU slows itself down at its temperature limit. On the test laptop it reached the limit within 20 seconds of writing, and sustained speed was 5 to 20% below the cool figures at a 131,072-token window. Better cooling should raise it; that was not measured.
- **Other programs' graphics memory.** When the desktop is drawn by the same GPU, Windows and open apps hold several hundred MB that the cache cannot use.

## Settings

The panel saves context window, reasoning and draft model for each model, and idle unload and graphics card use for all models. `/aistra set <name> <value>` changes any setting below for all models. Saved values live in `~/.dsh/aistra/settings.json` and take priority over the plugin's row config, where `modelDirs` and `extraArgs` are set. Changing a setting never unloads a model: the panel offers **Reload** when the loaded model was started with older settings.

| Setting | Default | Meaning |
|---|---|---|
| `modelDirs` | `['~/Models']` | Folders searched for `.gguf` files; the first one is created if missing |
| `contextSize` | `65536` | Context window offered to DSH, capped by the model's own limit |
| `maxOutputTokens` | `0` | Cap on one answer, thinking included, when a request sets none; `0` means no cap, so an answer can use what the context window has left |
| `reasoning` | `off` | Reasoning level a model starts with, when the model supports that level |
| `speculative` | `auto` | `auto`, `off`, `drafter` (force the paired drafter) or `mtp` (the model's built-in head) |
| `draftLength` | `0` | Tokens drafted per step; `0` chooses by drafter and placement |
| `expertCacheMiB` | `-1` | GPU cache for experts in system memory; `-1` lets the engine take all free graphics memory, `0` disables |
| `expertCpuSharePercent` | `0` | Percent of expert-cache misses the CPU computes instead of uploading them to the GPU |
| `vramMarginMiB` | `350` | GPU memory left unused |
| `threads` | `0` | CPU threads; `0` uses the engine default |
| `idleUnloadMinutes` | `20` | `0` keeps the model loaded |
| `useGpu` | `true` | `false` runs on the CPU |
| `promptCacheOnDisk` | `true` | Keep what the model has read on disk across reloads |
| `kvCache` | `auto` | `f16` is full precision; `q8_0` keeps the context in 8-bit form: about half the graphics memory, slightly different answers; `auto` uses `q8_0` when the model does not fit the GPU whole |
| `autoDownloadRuntime` | `true` | Download the engine when it is missing |
| `runtimeDir` | `''` | Use an existing llama.cpp folder instead |
| `extraArgs` | `[]` | Extra `llama-server` arguments, appended last |

## Limits

- One local model runs at a time. A request for a second model fails while the first is still answering.
- While the engine downloads, the model loads, or a long prompt is read, the chat shows only its normal waiting state. `/aistra` reports the current phase.
- Images are not sent to local models; DSH replaces them with a text placeholder.
- The automatic engine download covers Windows x64. Elsewhere, install llama.cpp and set `runtimeDir`.
- The engine log is `~/.dsh/aistra/logs/engine.log`.

## Measured on an RTX 2070 laptop (8 GB)

Qwen4-35B-A3B at IQ4_XS (33 GB), Core i7-10875H, 64 GB DDR4-2933, PCIe 3. Tokens per second while writing 400 to 1,200 tokens, thinking off. "Cool" starts with the GPU near 62 °C; "hot" is back-to-back runs with the GPU at its 87 to 93 °C limit.

| Setup | Context window | Cool | Hot |
|---|---|---|---|
| Aistra 0.1: build b13368, full-precision context, 0.6 GB expert cache | 131,072 | 21 | 17 |
| Aistra 0.2: build b13712, automatic settings (2.1 GB expert cache) | 131,072 | 25 | 20 to 24 |
| Aistra 0.2, automatic settings (3.2 GB expert cache) | 65,536 | 31 to 34 | not measured |
| Aistra 0.2, automatic settings (3.7 GB expert cache) | 32,768 | 35 | not measured |
| Aistra 0.2 with the built-in draft head, 1 token | 65,536 | 28 to 32 | not measured |
| Aistra 0.2 with the built-in draft head, 2 tokens | 65,536 | 26 to 32 | not measured |

Reading a 56,000-token prompt at a 131,072-token window took 79 seconds (713 tokens per second) with Aistra 0.2 and 140 seconds (400 tokens per second) with Aistra 0.1. With that much context held, writing ran at 16 to 19 tokens per second on the hot laptop with either version.

Letting the CPU compute half of the cache misses gave 28 to 30 tokens per second cool at 131,072 tokens, and 18 to 22 hot, against 20 to 24 without it.
