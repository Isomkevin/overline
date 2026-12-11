# Production environment

| Machine | What it is | Tools found | Graphics |
| --- | --- | --- | --- |
| Kevin's PC (Windows) | 8 threads, 16 GB RAM | Claude desktop built-in browser (Chrome 156, WebCodecs, WebGPU) | Intel UHD 620 (D3D11) |
| Linux VM on Kevin's PC (device shell) | 4 cores, 3 GB | Node 22, npm, FFmpeg 4.4, Python 3, git | None |
| Cloud workspace | 2 cores, 7 GB | Node 22, FFmpeg 6.1, Python 3 (numpy, scipy, Pillow, Playwright), Google Chrome | Software WebGL (llvmpipe) |

Not found: DaVinci Resolve, Premiere, Blender, OBS, sox, any TTS engine. (Windows desktop apps not checked.)
Network: pip and npm work in the cloud; other hosts are blocked by the allowlist. No paid AI or voice services used.

## Render test (done)

The packaged build (`overline-play.zip`) served in the cloud loaded `/play` in headless Chrome at 1920×1080. Assets
took 1.5 s, shaders 8.9 s, the session was ready in 10.4 s. The game put itself on Minimum graphics with a CPU
warning. The title menu, the C-26 and the Elderhill Raceway card rendered correctly. File:
`cloud_render_test_title_menu.png`.
