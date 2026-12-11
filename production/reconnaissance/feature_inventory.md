# Feature inventory: what can be shown as gameplay

Status key: **Implemented** = in code, documented and filmable. **Implemented, conditional** = works but
needs something set up first. **Partial** = present but limited. **Planned** = no code, not to be shown as gameplay.

| Feature | Status | Can it be filmed? | Notes for honest presentation |
| --- | --- | --- | --- |
| 500 Hz vehicle physics, thermal tyres (LibreCorsa) | Implemented | Yes | Inherited from LibreCorsa. Credit it in investor/walkthrough. |
| AI field racecraft: passes, defence, blue flags | Implemented | Yes | LibreCorsa's AI. Say "AI opponents", not "Overline's AI". |
| Contact, damage, penalties, VSC | Implemented | Yes | LibreCorsa |
| AI pit stops and wet tyres | Implemented | Yes, needs a long race | LibreCorsa |
| Replay, 12 cameras, clip export | Implemented | Yes (it's the capture tool) | LibreCorsa |
| Generated circuits (8 listed) + procedural venues | Implemented | Yes | Overline. Each one is proven drivable by AI races. |
| OR-26, OR-25, Overline GT cars, synthesised engine sounds | Implemented | Yes | Overline-owned |
| Live steering-wheel display, shift lights | Implemented | Yes (cockpit) | Overline |
| Race engineer radio (rule-based calls) | Implemented | Yes | Browser speech synthesis, not an AI model |
| Engineer Q&A answered by a local LLM | Implemented, conditional | Needs Ollama/LM Studio on the PC | Without it, the answers are rule-based fallback. Label them that way. |
| Voice questions via Whisper in the browser | Implemented, conditional | ~40 MB download once | Optional |
| Ghost clone of the player | Implemented, conditional | Needs 3 clean player laps | Kevin to drive |
| Neural clone, clone sharing | Implemented | Yes, after a clone exists | Headless figures are from the repo's experiments; quote them as such |
| The Overlord: trial, mood, nemesis, omens | Implemented, conditional | Needs clones first | LLM decree only with a local AI; otherwise rule-based text |
| Research env, benchmark, trained driver | Implemented | Terminal/data only | Investor video as technology |
| MCP bridge (Claude Desktop) | Implemented | Yes, with Claude Desktop set up | Never drives |
| Overline Cloud, creator generators, marketplace | Partial (client side; server is separate) | Not without a server | Future/opportunity only |
| Commerce (paid packs, sponsor boards) | Implemented behind a build flag, off by default | No | Don't show |
| Career, multiplayer, VR, 12 languages | Implemented (LibreCorsa) | Yes | Inherited |
| Motorsport management (Team Principal, loopholes, AI constructors) | Planned, no code | No | Investor "vision" section only, clearly labelled |
| AI-generated tracks on a schedule, RL-trained AI field | Planned / research | No | Future |

## Content licensing for promo use

- Safe: OR-26, OR-25, Overline GT, the 8 generated circuits (CC0), synthesised engine sounds, the Overline logo.
- With credit: Overline C-26/C-25/LMDh (CC BY 4.0 models), the public-domain soundtrack.
- Exclude: CC BY-NC-SA GT3 models (AMG, BMW) in any commercial or investor use. Also exclude LibreCorsa-only
  content (RISE Motordrome, Rwanda, LC26/LC25 assets, sealed liveries/sounds), and the media in `docs/media`
  that shows them.
