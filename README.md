# ShotAgent

A local, single-user idea-to-episode studio. No API keys, cloud accounts or separately installed video tools are required.

## Run

Use Node.js **22.13+** with npm, a recent browser with H.264 support, and a writable local directory. From the project root:

```powershell
npm.cmd ci
npm.cmd start
```

Open **[http://127.0.0.1:4173](http://127.0.0.1:4173)**. The first install needs npm registry access for the platform-specific SVG renderer and FFmpeg binary. Keep optional dependencies enabled. After installation the demo runs offline. On macOS/Linux use `npm` instead of `npm.cmd`.

Stop with **Ctrl+C**. Restart with the same command and reopen the project from the top-left menu or its bookmarked URL. SQLite lives in `data/studio.sqlite`; media lives in `data/media/<project-id>/`. Set `PORT` or `STUDIO_DIR` before starting to override those defaults. Run only **one server per data directory**.

## Five-minute walkthrough

1. **Create.** Leave the prefilled park idea and three episodes, then choose **Create series**. Under **Story & script**, select each brief to review its two scenes, previous facts and new fact. The tip is introduced in episode 1, practised in episode 2 and used in the match in episode 3. **Edit scene** changes location, action or dialogue. Under **Storyboard**, the first two shots share a scene. Compare their states and the Yuvraj and Shivaji Park v1 pins across episodes.
2. **Render and export.** Wait for 9/9 frames. **Approve & render all (9)** starts parallel jobs. Inspect clips with the timeline and **Frame / Clip** controls. After 9/9 clips, **Accept all clips (9)** assembles three independent exports. Open **Exports** to play or download each seven-second MP4. The links underneath show the actual ordered clip versions. Bulk controls apply across episodes; the sidebar acts on just the selected shot.
3. **Repair a clip.** In **Storyboard**, select episode 1, shot 1 and **Simulate shirt drift**. Play clip v2: halfway through, the blue shirt changes to pink. **Frame v1** is still blue. Switch to **Clip v2**, choose **Retry clip**, inspect v3 and **Accept clip**. Episode 1 now exports as v2 with clip versions **3, 1, 1**. The original frame and other episodes are unchanged. **History** retains the previous files, approvals, defect and input pins. You can also **Flag** a frame or clip yourself.
4. **Change a reference.** Under **References**, choose **Review replacement** on Coach. Check the impact list: episode 1 shots 2 and 3, their clips and episode 1's export. Change the color and **Approve replacement**. Only those frames regenerate. Review, render and accept the replacements. To see a series-wide impact list, inspect Yuvraj instead.
5. **Recover.** On an existing clip, choose **Fail clip job**. Wait for the failed-stage banner, stop and restart the server, and reopen the project. Other shots remain playable. Choose **Retry job**, then **Accept clip** to restore the export. The automated checks below also deliver duplicate and late completions without relying on timing.

To try another story, choose **New project** and enter, for example, `Mira sets off to find a library above the clouds.` Select one to six episodes.

## Real vs. mocked

- **Real:** HTTP API, SQLite job queue and revision history, input dependencies, approvals, concurrent workers (two jobs per project, four total), PNG composition, H.264 encoding, ordered MP4 concatenation, seeking and downloads. The coordinator commits the selected revisions and next jobs together. A unique attempt token and pinned inputs fence late callbacks. Interrupted jobs resume on startup; failed jobs need an explicit retry, with three attempts total per job.
- **Mocked:** local templates write and direct the cricket arc or a general adventure. Series facts are fixed when generated, not inferred again from free-text edits. Reference v1 is approved by default. Color changes the generated reference; notes are metadata. Silent synthetic cards use wardrobe and equipment symbols, not human likenesses, speech or generative video. Shirt drift is an injected visual change with a simulated flag, not computer vision. Mock provider cost is zero.
- **Continuity:** **Edit** on shot 2 lets you mark a deliberate cut or include the previous accepted clip's final frame as an inset. Otherwise the starting state must match shot 1's ending state. The inset creates an explicit dependency: replacing shot 1's clip then invalidates shot 2's frame as well.
- **Scope:** loopback only, no accounts or authentication. Jobs and media are looked up within their project. Do not expose this demo as a multi-user service.

## Verify

```powershell
npm.cmd test
```

The [integration tests](./test/studio.test.js) use isolated temporary databases and real FFmpeg. They finish jobs out of order and compare decoded video frames with the ordered inputs, sample the shirt color on both sides of the defect, verify exact revision IDs and archived media, and exercise restart, retries, duplicate and stale delivery, edits, continuity and project isolation.

## Local API

`POST /api/projects` with JSON `{"idea":"Mira follows a compass.","count":3}` returns HTTP 202 and `{id, jobId}`. Poll `GET /api/projects/:id/jobs/:jobId` for that job or `GET /api/projects/:id` for the full snapshot, including progress, revisions, jobs and reference impact. `current: 1` denotes the selected version. `inputs` holds ordered revision IDs. Media is available at `GET /api/projects/:id/media/:revisionId`.

Send JSON to `POST /api/projects/:id/actions`, for example `{"action":"approve","ids":["<frame-or-clip-id>"]}`, `{"action":"retry","revision":"<clip-id>"}` or `{"action":"retryJob","jobId":"<failed-job-id>"}`. Accepting the last required clip queues the episode export automatically.
