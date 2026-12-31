# Local Ogg Opus audio assets

The existing MP3 source recordings are retained for older browsers and actual media/network failures. Supported browsers select the matching Ogg Opus asset only on playback. No audio is preloaded at startup. Japanese speech synthesis uses installed local Japanese voices only, never a cloud voice or external generation API. A recording for a different card is not substituted merely because its romanization matches.

## Regenerate and verify sidecars

From `index/`, use Python 3, NumPy and FFmpeg with libopus. Set `FFMPEG_EXE` to a trusted local FFmpeg binary or use the local `imageio_ffmpeg` binary. The converter reads original files without changing them, writes only validated `.ogg` sidecars, and regenerates `src/audio/audio-assets.generated.ts` from shipped paths.

```sh
python tools/generate-audio-opus.py --sample --report tmp/audio-opus/sample-qa.json
python tools/generate-audio-opus.py --workers 2 --report tmp/audio-opus/full-qa.json
python -m unittest discover -s tools -p test_generate_audio_opus.py
```

An existing different sidecar is not overwritten unless `--replace` is explicitly supplied. Review exclusions/quality metrics before using that option. All source and converted files are SHA-256 recorded; channel count is preserved, duration and RMS are compared, and output must not increase source clipping. Speech is normally 48 kbps VBR mono (64 kbps when needed); stereo UX effects use 96 kbps VBR. The converter requires at least 10% and 512-byte savings, and keeps MP3 only when conversion is below the quality gate. Measurements are objective technical checks, not a substitute for listening tests by a human.

The initial corpus contains 1,221 MP3 files (18,577,759 bytes). 1,219 eligible Ogg sidecars total 5,866,084 bytes; the two excluded MP3-only files remain available. A browser that can play every selected Opus recording would transfer 5,903,637 bytes for this corpus instead of 18,577,759 bytes (68.22% less), although repository and complete offline distribution size increase to preserve MP3 compatibility. Assets are fetched on demand, not all at once.

The service worker caches only full, bounded, same-origin audio responses. The currently served range is generated from a complete response; partial HTTP 206 bodies are never stored. Previously played recordings can be replayed offline when present in the bounded audio cache. Unvisited recordings still require a network connection or a local voice.

Actual desktop/mobile Chromium and isolated Opera GX browser tests cover Ogg playback, capability-selected MP3, real network and decode fallback, no cold audio loads, and offline Ogg replay. The unsupported-codec branch is a capability simulation; physical Safari/iOS compatibility must still be verified on a device.
