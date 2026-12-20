# Importing QuickTime VR panoramas into Studio

## Try a round trip

1. Download [Archipelago](../frontend/tests/fixtures/studio/archipelago.mov) and open **Cast → Add panorama**. Select the local movie. No QuickTime installation is required.
2. Inspect **Harbor** and **Lighthouse** in the map. Both start facing the other location. Choose **Test links**. Drag to turn around, use the arrows to adjust your view and scroll to zoom.
3. Click the lighthouse in the daytime view. The camera moves to the island and looks back at the harbor by moonlight. Click the houses to return. The move is a link between two separate images. Each destination opens at its own saved camera.
4. Choose **Back to map → Save panorama**. Place the Cast member on Stage. Save and reopen the project, then check the same two links in Preview and in an exported Player. Keep the original movie separately if you need to repeat the conversion.

The equivalent import through the [Studio bridge](STUDIO_DEV_MCP.md#import-a-linked-panorama) uses `cast.panorama.import`. Both paths check the complete movie before saving anything. The resulting Cast member contains both views and links. The project and Player include **every converted view**, including ones you never visit during a run. Review all of them before sharing a package.

## Control the crossing from a movie script

Place the imported panorama on the first frame. In **Window → Code**, choose **Movie** and use the [panorama tour example](../hugo/content/help/visual-nerve-script.md#control-a-panorama-tour). Choose the placement under **Panorama sprite · tour**. Review the saved source and allow it. Select **Preview Stage → Play**.

1. With `unlocked` false, click the lighthouse. The movie cancels the crossing. The camera stays in Harbor.
2. Stop the run, change `unlocked` to true and play again. Click the lighthouse to open the second view. Use Tab and Enter to follow the return link.
3. Pan and zoom. Choose **Pause → Verify replay**. The player reconstructs the same camera and sequence of links. The original Cast member keeps its saved start view.

**Fyrvakten** uses the [Lotsen movie script](../frontend/tests/studio-e2e/lighthouse-movie.ts). Its first click asks the lighthouse keeper for clearance and zooms to 45°. The second click crosses to the island. The keeper updates the signal and logbook on separate sprite channels. The [browser test](../frontend/tests/studio-e2e/panorama-scripts.spec.ts) runs the script against two small test images in Studio and the offline Player. It also checks a link just outside the original view.

Use [live panorama controls](STUDIO_DEV_MCP.md#control-a-live-panorama) to drive the same interaction over REST or MCP. **Test links** in Cast checks the saved map alone. QuickTime actions and Lingo source from other files are never executed.

## Conversion rules

Studio reads a limited subset of Apple's [QuickTime VR track format](https://developer.apple.com/documentation/quicktime-file-format/qtvr_track). The reader works from the local bytes and never opens data references or runs movie scripts. The track layouts and atom fields follow the [QuickTime File Format, chapters 1 and 3](https://developer.apple.com/standards/qtff-2001.pdf#page=159).

| Movie data | Result in Studio |
| --- | --- |
| World header and node list | The `vrsc` start ID and the order in `vrnp` are preserved. Each local panorama has its `ndhd` ID and name. Mac Roman and UTF-8 labels are accepted. |
| [Cubic panorama](https://developer.apple.com/documentation/quicktime-file-format/cubic_panoramas) | Six upright square JPEG or PNG faces per view become one 2:1 image. The importer samples front, right, back, left, up and down along spherical rays. A 512-pixel face gives a 2048 × 1024 image. The conversion resamples the artwork and recompresses JPEG images. |
| Camera | The starting direction and vertical field of view come from `cuvw`. The cylindrical compatibility values in `pdat` would give a cropped view. [QuickTime VR increases pan to the left](https://leopard-adc.pepas.com/documentation/QuickTime/InsideQT_QTVR/insideqt_qtvr.pdf#page=47). Studio increases it to the right, so a QTVR pan of 270° becomes +90°. Positive tilt remains up. |
| Hotspot | A `hots` ID selects pixels in the corresponding raw 8-bit mask track. Studio finds the angular bounds of the rectangle on its cube face. The new spherical rectangle can extend slightly outside the original curved top or bottom edge. Check the corners in **Test links** and refine them on the map. |
| Link | Each `link` target must resolve to a node in the movie. Studio preserves the hotspot ID, name and destination. Navigation uses the target's starting camera. |

The supplied movie starts in **Harbor**, node 1. Its hotspot 1 leads to **Lighthouse**, node 2. Hotspot 2 returns to node 1. Both cameras start at pan 0°, tilt 0° and a vertical field of view of 60°. Both masks have a 32 × 40 rectangle centered on a 128 × 128 front face. The imported region spans about 28.07° horizontally and 34.71° vertically.

## When conversion needs manual work

- Choose a self-contained QTVR 2 movie up to 8 MiB with one world track, one panorama track, one image track and an optional hotspot track. Use a single local media data atom, 32-bit sample offsets, synchronized tracks and one sample description per track. Additional tracks, external files and changes in playback timing are unsupported.
- Use 1–32 full spheres with standard cube orientation and up to 1024 pixels per face. Converted views together can contain at most 33,554,432 pixels. Each saved image must fit within 2 MiB and the project's image budget is 8 MiB. The saved field of view must be between 20° and 110°.
- Each view can have up to 64 links. Each needs a rectangular set of mask pixels entirely on one of the four side faces. Compressed masks, freehand shapes, hotspots crossing cube boundaries and destination camera overrides require manual adaptation.
- For cylinders, object movies, subdivided cubes or other unsupported content, export **complete 2:1 views** from the source application when possible. Choose those PNG or JPEG files in **Add panorama**, then draw the links and set the cameras yourself. A cylinder has no imagery for the missing poles.
- Keep the original if you need constraints, comments, custom cursors, audio, timed effects, scripts or URL actions. Those features are outside this conversion. Studio rejects URL hotspots. Replace links to the web manually.

## Reproduce the reference

The [fixture generator](../scripts/studio-qtvr-fixture.mjs) draws the two panoramas and writes the movie from scratch. It uses the frontend's Playwright Chromium installation. The [reader tests](../frontend/tests/studio-qtvr.test.ts) exercise geometry, track sync, labels, links, PNG and JPEG data, cancellation and malformed movies.

```sh
node scripts/studio-qtvr-fixture.mjs
file=frontend/tests/fixtures/studio/archipelago.mov
ffprobe -v error -show_entries stream=codec_tag_string,nb_frames,duration -of csv=p=0 "$file"
ffmpeg -v error -i "$file" -map 0:2 \
  -vf 'tile=6x1:nb_frames=6,v360=input=c6x1:output=equirect:in_forder=frblud:w=2048:h=1024' \
  -fps_mode passthrough 'reference-%d.png'
```

The two-second movie has two samples each in `qtvr` and `pano`, twelve JPEG samples and twelve raw mask samples. The last command gives an independent projection to compare with the imported views. FFmpeg reads the image track. It does not test the original QuickTime VR controller or Director plug-in. This fixture establishes the supported profile. A broader compatibility claim needs examples from additional legacy authoring tools.
