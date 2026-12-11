// Joins your in-race clip and the Paddock clip into the submission video, with the game's audio kept:
//   node record/assemble.mjs path/to/race-clip.mp4        → record/out/overline-burn-the-chat.mp4
// Record the race clip yourself (it needs your graphics card): open /play?pitwall=showcase, start any race, and
// press Win+Alt+R (Xbox Game Bar) for about 75 s. The shot list is in docs/pit-wall.md.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const race = process.argv[2];
const paddock = path.resolve("record/out/paddock.mp4");
if (!race || !existsSync(race)) throw new Error("Give the path of your race clip: node record/assemble.mjs race.mp4");
if (!existsSync(paddock)) throw new Error("Record the Paddock first: node record/record-paddock.mjs");
const out = path.resolve("record/out/overline-burn-the-chat.mp4");
// Both scaled to 1920x1080 at 30 fps; the Paddock clip gets a silent track so the two can be joined
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error", "-i", race, "-i", paddock, "-f", "lavfi", "-t", "60", "-i", "anullsrc=r=48000:cl=stereo",
  "-filter_complex",
  "[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[v0];" +
    "[1:v]scale=1920:1080,fps=30,setsar=1[v1];[0:a]aresample=48000[a0];[2:a]atrim=0:60[a1];" +
    "[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]",
  "-map", "[v]", "-map", "[a]", "-shortest", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out,
]);
console.log("Saved", out);
