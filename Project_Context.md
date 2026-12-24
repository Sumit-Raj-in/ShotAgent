# Coding brief: idea-to-episode video studio


## Objective


Build a runnable prototype of an agentic content creation platform. A creator provides a one-line idea and receives a series outline, an editable screenplay for each episode, a storyboard, and one ordered video output per episode. The main engineering challenge is preserving identity and story continuity while letting the creator fix a single shot without rebuilding the series.


Example input: “Yuvraj is sitting on a bench in Shivaji Park, Mumbai. He sees Sachin Tendulkar practising, walks over, and asks for cricket tips.” An illustrative three-episode arc is **meet Sachin → practise the tip → apply it in a match**. Use this as a demo, not as the only accepted input.


## Creator workflow


1. Create a project with an idea and optionally an episode count or target duration. Start generation asynchronously; return a job ID and show progress.
2. Review the series outline and episode screenplays. A screenplay consists of ordered scenes with location, action, and dialogue. Track facts introduced in each episode so later episodes build on them.
3. Review or replace reference assets for recurring characters, locations, and props. Approving a change creates a new version rather than silently altering previously approved work.
4. Review the shot list and generated storyboard frames. A scene can have multiple shots. Each shot describes camera view, action, duration, referenced assets, and starting and ending state.
5. Render approved shots, inspect results, and assemble accepted clips in **timeline order**, not job completion order. Expose one export per episode.
6. Support edits and targeted retries. Preserve unaffected approved outputs; show which dependent outputs need review or regeneration.


## Architecture and ownership


| Component | Responsibility |
|---|---|
| Creator interface and project API | Submit ideas, inspect and edit artifacts, approve revisions, start renders, inspect progress, retry failures, and access previews and exports. |
| Writer and director roles | Writer produces the outline, series facts, and screenplays. Director converts scenes to structured shot plans. Both may use mocked model calls. Validate their structured outputs before scheduling dependent work. |
| Durable workflow coordinator | Persist work and dependencies; schedule ready steps, pause for approvals, resume after interruption, and handle retries. Agents do not manage job state or select which revision is current. |
| Media workers and provider adapters | Resolve asset IDs to reference media, generate storyboard frames, animate accepted frames, check continuity, and assemble selected clips. Parallelize independent shots. |
| Storage | Keep project metadata, revisions, approvals, dependency edges, timeline order, and job state in a database. Store media separately and reference it by stable keys. |


These are logical boundaries, not mandatory microservices. A single backend with a worker, a local database, and a media directory is sufficient for the prototype. No particular language, framework, cloud account, or paid provider is required.


## Continuity model


- **Series facts** say what has happened and when: Yuvraj learns the tip in episode 1; it is not something he already knows at the start.
- **Versioned asset references** say what something looks like: character views, wardrobe variants, a park layout locating the bench relative to the nets, and a bat reference. Resolve the exact pinned versions rather than passing only names to the renderer.
- **Shot state** says what is true now: Yuvraj starts seated and empty-handed, stands, and ends beside the bench. Compare adjacent states within a continuous scene; allow a deliberate cut or time jump.
- **Observed continuity** is distinct from a valid plan. A clip can drift even when its starting frame is correct. Allow a continuity check or the creator to flag the frame or clip. A mock may use a simulated defect instead of claiming to detect visual errors.


Track lineage at least as precisely as: **asset revision + shot plan revision → frame revision → clip revision → episode export revision**. If a shot explicitly uses the preceding clip’s final frame, track that dependency too. A timeline selects an ordered list of specific clip revisions.


## Mock contracts and scope


Suggested provider boundaries (names are illustrative):


- Writer: idea and constraints → series plan; episode brief and relevant story facts → screenplay.
- Director: screenplay and asset catalog → ordered shot plans and missing asset requests.
- Image provider: description and optional references → asset image; shot plan and resolved references → storyboard frame.
- Video provider: accepted frame, motion instruction, duration → provider job ID; status lookup → pending, failed, or completed with a clip reference.
- Assembler: ordered clip revisions → episode export.


The mock path should run end to end without credentials. Clearly label synthetic previews and outputs. Prefer playable local stand-in clips and an episode export where feasible; if assembly is mocked, expose an ordered, previewable timeline and identify it as a mock rather than presenting a nonexistent video as rendered. Synchronized speech, original music, publishing, collaboration, and model training are outside the first pass.


## Reliability and quality targets


- Keep submission and editing responsive while render work runs in the background. Report completed/total shots and the failed stage.
- Persist completed work across restarts. Bound retries, deduplicate repeated completions, and bind jobs to input revisions. A late result must not overwrite a newer edit.
- Apply per-project concurrency limits when sharing render capacity. Scope access to the project for both metadata and media in a multi-user deployment.
- Useful metrics: time to first storyboard, time to final export, reviewed continuity defects, and render cost per approved video minute. No production scale or numeric SLA is specified.


## Acceptance walkthrough


1. Submit the park idea for three episodes. Inspect three connected briefs, their screenplays, and a scene decomposed into multiple shots. Verify recurring shots reference the same approved Yuvraj and park versions.
2. Approve frames and finish clip jobs out of order. Verify each episode output follows its own timeline.
3. Inject a defect: Yuvraj’s shirt changes midway through a clip whose storyboard frame is correct. Retry the clip and rebuild the dependent export. The frame and unrelated clip revisions must stay unchanged.
4. Change the reference used by a frame. Show which frames, clips, and exports depend on it; do not silently rewrite approved history.
5. Fail one clip job, restart the worker, then retry. Previously completed shots must remain available. Deliver a duplicate completion and a stale completion after an edit; neither may change the current timeline incorrectly.


Provide local run instructions and a short demo path explaining what is real, what is mocked, and how to exercise the repair scenario.



