# Aistra: local models for DeepSeek Harness

Aistra runs GGUF model files on your own computer and offers them to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) as ordinary models. It needs no other app such as Ollama or LM Studio: it downloads and manages its own copy of the [llama.cpp](https://github.com/ggml-org/llama.cpp) engine and chooses the engine settings for your hardware.

- **One panel for everything.** Find model files, set the context window and reasoning level, load and unload.
- **Tuned for models larger than the graphics memory.** For mixture-of-experts models such as Qwen4-35B-A3B, Aistra keeps the dense layers on the GPU and turns all remaining graphics memory into a cache for the most used experts.
- **Model status in the session.** An entry below the message box shows loading, prompt reading and memory use as bars.
- **Answers are not cut off.** When a conversation outgrows the context window, DSH condenses it and tries again.
- **Tools work.** DSH's tool calling, reasoning levels, cancellation and prompt caching are supported.

Aistra is a community plugin. It is not affiliated with DeepSeek.

## Requirements

| | |
|---|---|
| DeepSeek Harness | 0.3.0-rc.5 or newer in the 0.3 series, or 0.4.0-rc.1 or newer in the 0.4 series |
| Operating system | Windows x64 for the automatic engine download |
| Graphics card | NVIDIA with a current driver (the engine uses CUDA 13), or none: models then run on the processor |
| System memory | About the size of the model file, plus what your other programs need |
| Disk | About 630 MB for the engine with NVIDIA support, 27 MB for the CPU-only engine, plus your model files and the prompt cache |

Aistra was developed and measured on one Windows laptop with an NVIDIA GPU. On Linux and macOS the engine is not downloaded for you: install llama.cpp yourself and point `runtimeDir` at it. That path is untested.

## Install

```sh
dsh plugin --profile web add dsh-aistra
```

Use the name of your own profile in place of `web`; DSH Desktop uses `desktop`. In DSH Desktop you can also ask the agent to install the package. The package is plain JavaScript with no dependencies and no install scripts, so nothing is built or run at install time.

To install from source instead of npm, use `github:w3a11y/dsh-aistra` in place of `dsh-aistra`.

## Use it

1. Open **Settings** > **Models** and choose **Run local model**, under **Add model provider**.
2. The panel lists the `.gguf` files in `~/Models`, up to four folders deep. Split models (`-00001-of-0000N.gguf`) count as one model. Add other folders under **Model folders**, with **Browse…** or by pasting a folder or file path.
3. For each model, choose its **Context window**, **Reasoning** level and **Draft model** setting. The reasoning levels offered are the ones the model's own chat template accepts. The line below shows where the model will run and how much graphics and system memory it needs.
4. Choose **Load**. The model's card shows the progress. **Unload** frees the memory.
5. Open the model picker in a chat and choose the model under **Aistra (local)**. Sending a message to a model that is not loaded loads it first.

The first load downloads the engine. A large model takes from seconds to several minutes to load. Its first answer starts after it has read DSH's instructions and tool list, which are about 42,000 tokens with the default preset and can take a minute or more.

**The first start after a graphics driver update is slow, once.** On some NVIDIA cards, the GeForce RTX 20 series among them, the driver compiles the engine's graphics code the first time it is used and keeps the result. On the test laptop that took about four minutes: two while loading and two before the first answer. During it the model's memory is already in use and nothing else seems to happen. Aistra shows **Preparing graphics card** and counts the compiled parts. Later starts take seconds, until the driver or the engine changes again.

### Model status in a session

In a session that runs on a local model, the **Aistra** entry below the message box names what the model is doing: not loaded, loading, reading the prompt (with a progress bar), answering, or ready. Choose it to open **Aistra model status**, which shows as bars:

- how far the prompt has been read,
- how full the context window is, and the size at which the conversation is condensed at the latest,
- graphics memory in use, with the card's load and temperature,
- the share of the experts held on the graphics card,
- system memory in use, and the model's part of it.

It also shows the speed of the last answer, and offers **Unload** and, after a settings change, **Reload**.

The entry belongs to the session. It shows when a local model is chosen in the session's model picker, which includes the default model of a new session, or when a local model answered the latest message. Sessions that run on another provider do not show it.

### Command and agent tool

The same operations are available as a command and as the `local_model` agent tool:

| Command | Effect |
|---|---|
| `/aistra` | Show the loaded model, its placement, the last answer's speed, and the models found |
| `/aistra unload` | Stop the engine and free GPU and system memory |
| `/aistra rescan` | Look for new model files now |
| `/aistra add <folder>` | Search another folder for model files |
| `/aistra set` | List the settings; `/aistra set <name> <value>` changes one |

## What Aistra decides for you

- **Engine.** On first use Aistra downloads the official llama.cpp build `b13712` from GitHub into `~/.dsh/aistra/runtime` and checks its SHA-256. When a new Aistra version pins a newer build, it downloads that one and removes the old; if the download fails, the installed engine keeps working.
- **Placement.** Aistra reads the model file to learn how much of it is dense weights and how much is mixture-of-experts weights, then asks the engine how much GPU memory is free.
  - Everything fits: the whole model runs on the GPU.
  - Only the dense part fits: dense layers run on the GPU, experts stay in system memory, and all remaining GPU memory becomes an expert cache.
  - Not even the dense part fits: llama.cpp splits the layers itself, which is slower.
- **Draft model (speculative decoding).** A draft model file (DFlash, DFlash2) placed anywhere under the model folders is paired with its model by name. In `auto` mode Aistra uses it only when the whole model runs on the GPU. With experts in system memory, drafting measured slower in every configuration tried, so it stays off unless you choose it for that model.
- **Prompt cache on disk.** What the model has read is written to `~/.dsh/aistra/cache`. After a reload, an idle unload or a DSH restart the model continues from it instead of reading again. The file takes about 60 MB for every 1,000 tokens and is skipped when the disk has less than that plus 3 GB free. Turn it off under **Advanced**.
- **Room for the answer.** An answer has no length cap of its own. Aistra keeps one sixth of the context window free for it, at most 16,384 tokens. A conversation that has grown past that point, or an answer that fills the window while it is written, is reported to DSH as too long. DSH then condenses the conversation with the same model and sends the request again. This uses DSH's compaction plugin, which the standard presets include; without it the request fails with a message that says what to do.
- **DSH may condense earlier.** From DSH 0.4 its compaction plugin also condenses on its own, by default once a conversation leaves less than 32,768 tokens of the window free: at 32,768 tokens with a 65,536-token window, at 98,304 with 131,072. DSH's instructions and tool list alone can exceed the first figure, so with a 65,536-token window DSH can condense several times without gaining room before it pauses. A window of 131,072 tokens avoids this; so does a lower `headroomTokens` for the model in the `modelPolicies` of `@deepseek-ai/dsh-compaction-basic`.
- **Idle unload.** The engine stops after 20 idle minutes.
- **Side requests.** When DSH asks the local model for a session title, it does so while the first prompt is still being read. That request runs in a second slot, so it neither waits nor pushes the conversation out of memory.

## Performance

A mixture-of-experts model uses only a few of its experts for each token. When the model is larger than the graphics memory, the speed depends on how many of the experts a token needs are already on the GPU. Aistra therefore gives the expert cache every megabyte it can:

- The engine sizes the cache itself: it measures free graphics memory after the model and the context are placed and takes the rest, less `vramMarginMiB`.
- With `kvCache` at `auto`, the context is kept in 8-bit form whenever experts are in system memory. That halves its graphics memory, and the cache gets the difference.
- The experts are loaded into page-locked system memory, so a missing expert is uploaded to the GPU without a second copy.

**The context window is the setting that matters most.** Context memory and the expert cache share the graphics memory, so a smaller window leaves a larger cache. The model card shows what share of the experts fits at the chosen window.

### Measured

One laptop: RTX 2070 with 8 GB, Core i7-10875H, 64 GB DDR4-2933, PCIe 3. Model: Qwen4-35B-A3B at IQ4_XS (33 GB). Tokens per second while writing 400 to 1,200 tokens with thinking off, automatic settings.

| Context window | Expert cache | Tokens per second |
|---|---|---|
| 32,768 | 3.7 GB | 35 |
| 65,536 | 3.2 GB | 30 to 34 |
| 131,072 | 2.1 GB | 25 cool, 20 to 24 hot |

- **Reading.** A 56,000-token prompt at a 131,072-token window took 79 seconds (713 tokens per second).
- **Long conversations.** With 56,000 tokens of context held and the laptop hot, writing ran at 16 to 19 tokens per second.
- **Drafting.** At a 65,536-token window, DFlash2 drafting gave 13 to 28 tokens per second depending on draft length, against 30 without it.
- **Heat.** The laptop's GPU reaches its temperature limit within 20 seconds of writing and slows itself down. "Hot" above is back-to-back runs at that limit.

Other hardware was not measured. Graphics memory held by other programs, including the desktop itself when the same GPU draws it, is not available to the cache.

## Settings

The panel saves context window, reasoning and draft model for each model, and idle unload, graphics card use, the prompt cache and context memory for all models. `/aistra set <name> <value>` changes any setting below for all models. Saved values live in `~/.dsh/aistra/settings.json` and take priority over the plugin's row config, where `modelDirs` and `extraArgs` are set. Changing a setting never unloads a model: **Reload** is offered when the loaded model was started with older settings.

| Setting | Default | Meaning |
|---|---|---|
| `modelDirs` | `['~/Models']` | Folders searched for `.gguf` files; the first one is created if missing |
| `contextSize` | `65536` | Context window offered to DSH, capped by the model's own limit |
| `maxOutputTokens` | `0` | Cap on one answer, thinking included, when a request sets none; `0` means no cap |
| `reasoning` | `off` | Reasoning level a model starts with, when the model supports that level |
| `speculative` | `auto` | `auto`, `off`, `drafter` (force the paired draft model) or `mtp` (the model's built-in draft head) |
| `draftLength` | `0` | Tokens drafted per step; `0` chooses by drafter and placement |
| `expertCacheMiB` | `-1` | GPU cache for experts in system memory; `-1` lets the engine take all free graphics memory, `0` disables it |
| `expertCpuSharePercent` | `0` | Percent of expert-cache misses the CPU computes instead of uploading them to the GPU |
| `vramMarginMiB` | `350` | GPU memory left unused |
| `threads` | `0` | CPU threads; `0` uses the engine default |
| `idleUnloadMinutes` | `20` | `0` keeps the model loaded |
| `useGpu` | `true` | `false` runs on the CPU |
| `promptCacheOnDisk` | `true` | Keep what the model has read on disk across reloads |
| `kvCache` | `auto` | `f16` is full precision; `q8_0` takes about half the graphics memory and can change answers slightly; `auto` uses `q8_0` when the model does not fit the GPU whole |
| `autoDownloadRuntime` | `true` | Download the engine when it is missing |
| `runtimeDir` | `''` | Use an existing llama.cpp folder instead of the managed engine |
| `extraArgs` | `[]` | Extra `llama-server` arguments, appended last |

## Privacy and security

- **Aistra keeps your prompts on your computer.** Models run in a local `llama-server` process. Aistra sends no telemetry and contacts no service of its own.
- **DSH itself may use a cloud model for side tasks.** From DSH 0.4, session titles and some other small tasks go to DeepSeek Flash when you are signed in to a DeepSeek account or have saved a DeepSeek API key, even in a session that runs on a local model. To keep them local, set **Default auxiliary model** to your local model in **Settings** > **Models**. Without a DeepSeek account or key they follow the session's model.
- **One download.** The only network request is the engine download from `github.com/ggml-org/llama.cpp` releases, checked against SHA-256 values fixed in this package. Set `autoDownloadRuntime` to `false` and `runtimeDir` to a folder of your own to avoid it.
- **Local engine only.** The engine listens on `127.0.0.1`, on a free port, and requires a random key created for each start.
- **Files.** Aistra reads the model folders you configure and writes only under `~/.dsh/aistra`: the engine, settings, logs and the prompt cache. The prompt cache holds what the model has read, which includes your conversations.
- **Owner only.** The panel's requests are accepted from the DSH owner only.

## Limits

- One local model runs at a time. A request for a second model fails while the first is still answering.
- Images are not sent to local models; DSH replaces them with a text placeholder.
- A model whose chat template has no tool support can chat, but DSH's tools do not work with it. The model card says so.
- Condensing a conversation is done by the local model itself and can take a minute or two.

## Troubleshooting

| Problem | What to do |
|---|---|
| The engine does not download | Check the internet connection and that the disk has room, then send the message again. `/aistra` reports the current phase. |
| A model is missing from the panel | Choose **Rescan**. A split model is listed only when all its parts are present; the panel names what it skipped and why. |
| Loading fails | The message under the model's card gives the reason. The engine log is `~/.dsh/aistra/logs/engine.log`. A smaller context window needs less graphics memory. |
| Loading seems stuck with the memory already full | After a graphics driver update the driver compiles the engine's graphics code once, which takes a few minutes. Let it finish: cancelling keeps the parts already compiled, but the load starts over. |
| Answers are slow | Choose a smaller context window, close programs that use graphics memory, and check the temperature in **Aistra model status**. |

## Uninstall

```sh
dsh plugin --profile web remove dsh-aistra
```

Delete `~/.dsh/aistra` to remove the engine, the prompt cache, the logs and the saved settings. Your model files are not touched.

## Development

The package is plain JavaScript with no build step.

| Path | Purpose |
|---|---|
| `index.js` | Host half: registers the model provider, the `/aistra` command, the `local_model` tool and the panel's routes |
| `client.js` | Browser half: the settings panel and the session status entry |
| `lib/plan.js` | Turns a model, the GPU and the settings into engine arguments |
| `lib/engine.js` | Starts, watches and stops `llama-server` |
| `lib/adapter.js` | Translates between DSH requests and the engine's chat API |
| `lib/runtime.js` | Downloads and verifies the pinned engine build |

To work on a checkout, install it as a link (`dsh plugin --profile web add link:/path/to/dsh-aistra`) and enable the row again after an edit to reload it.

Bug reports and pull requests are welcome at [github.com/w3a11y/dsh-aistra](https://github.com/w3a11y/dsh-aistra/issues). Please include your DSH version, GPU, model file and the engine log.

## License

[MIT](LICENSE). The llama.cpp engine that Aistra downloads is also MIT-licensed and is not part of this package. Model files have their own licenses.

## Listing

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.
