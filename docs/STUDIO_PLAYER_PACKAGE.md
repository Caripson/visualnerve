# Visual Nerve Studio Player packages

A Player package is a ZIP containing a saved Studio presentation and the Player needed to run it. A viewer can open it in a browser with the author’s editor closed. Playback, scenario changes, and Explore experiments run locally in the viewer’s tab.

## Review and download

Package authoring is available in the local Studio development preview. Start the preview and open a saved Studio project. [Start Studio locally](STUDIO_DEV_DEMOS.md)

1. Open **Window → Export Player package**.
2. Select the Score scenes, Explain steps, and Explore controls to publish. Choose the run seed, duration, and optional start marker or scenario. Select **Include saved model Behaviors** if the model should run its scripts.
3. Choose **Review package**. Check the saved revision, included and referenced scenes, Explain steps, audience controls, images, and exact versions and text of included Behavior sources. Use **Change selection** to revise the package before sharing it.
4. Choose **Download Player package** to save `<project>-player.zip`.

The export follows saved links from cues, buttons, Charts actions, and Explain steps to their target scenes. It includes the necessary Cast members and local images, referenced Chart objects, the native simulation topology and published scenarios, and the physics world when playback needs it. Internal Explore controls can be included for model or script dependencies. Only controls selected in the export dialog appear as viewer inputs.

The archive contains readable project data and any included script source. Workspace keys, permissions, sessions, revision history, and other projects are excluded. Export downloads the ZIP to the author’s device.

## Open or publish

**Static HTTPS hosting.** Extract the whole ZIP and upload the extracted files to a directory on your static HTTPS host. Keep `index.html`, `runtime.json`, `manifest.json`, `content.json`, and `assets/` together. Open the directory URL with a trailing slash, or its `index.html`. Serve the JavaScript, CSS, and JSON with their usual MIME types. Use a separate static origin and publish packages from a trusted source, since a hosted package runs the Player build shipped with it.

**Local ZIP import.** Open `/player-runtime/` on a host that provides the standalone Player. Use **Open Player package** to select the ZIP from your device. This route uses the Player already loaded in the browser and checks that its runtime identity matches the archive. If it reports a mismatch, host the extracted package with its bundled runtime. In the local Studio development preview, the installed Player is served on the same origin. [Local Player](http://127.0.0.1:5183/player-runtime/)

Once the Player finishes loading and checking the package, keep that tab open to continue playing offline. The package supplies the model, images, and runtime without external content requests during playback. Opening the hosted page in a new tab or reloading it requires access to the hosting origin.

## Play and inspect

Open **Behavior sources** when scripts are included. Expand a Behavior to inspect its exact source and version, then use its **Allow** button. The Player enables playback after all included sources are allowed. Approval belongs to the currently opened package in that tab and is cleared by reopening the package or reloading the page. Studio’s authoring approval carries no execution authority into a package.

Use **Play**, **Pause**, and **Reset** to control the run. Depending on the package, choose a **Scene** or **Scenario** in **Free play**, follow the published **Explain** steps, or change the included **Explore** controls. Charts shows the published projection in 2D. Reset restores the authored starting state and control values for the active selection.

## Version and integrity

The manifest records the saved diagram revision, package, Studio schema and Player host versions, included language versions, and the identity and SHA-256 digests of the runtime, project content, and media. Packages with physics also pin the solver version and fixed step size. The Player checks compatibility, references, and assets before execution. Author edits and later app releases leave an existing ZIP unchanged. Export a new package to share an updated revision.
