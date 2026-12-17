# Graphical Flow Calibrator

A Decaid plugin for visually comparing DE1 water flow with weight flow from a recorded shot. Version 0.1.7 lets you supply a missing original multiplier for each shot. It uses Auto Flow Calibration 2.1.1 to set Manual for the active profile.

![A simulated shot with a 17–23 second interval, a suggested multiplier of 0.722 and a manual selection of 0.717](docs/preview.png)

## Install on Decaid

1. Check that [Auto Flow Calibration](https://github.com/tadelv/decaid-de1-autocal-plugin/releases/tag/v2.1.1) is installed, loaded and ready. Turn on **Enable flow calibration** in AutoCal. If Decaid offers **Allow machine control**, grant it to AutoCal only. This graphical plugin needs only the API permission.
2. On the Decaid dashboard, open **Plugins → Install plugin → GitHub Release**. On some versions the install action is in the cogwheel menu.
3. Enter the repository name exactly as shown below. Install the latest release and load the plugin if necessary.

   ```text
   snowsnorry/graphical-flow-calibrator
   ```

4. In Streamline, tap **📈 Flow** under the temperature in **Brew**, or open **Settings → Extensions → Graphical Flow Calibrator → Open**.

For manual installation, download the plugin ZIP from the [latest release](https://github.com/snowsnorry/graphical-flow-calibrator/releases/latest) and select **Install plugin → ZIP file**. Leave the ZIP intact. GitHub's automatic source archives do not contain the built plugin.

## Browse shots and return to Streamline

- **From Brew** — tap **📈 Flow** below the temperature to open shots for the active profile. Refresh checks the current profile again. If Decaid cannot identify the profile, load one and refresh.
- **From a shot** — use the arrows below the main Streamline chart to browse shots. Hold the date or profile name between the arrows and choose **Open · Graphical Flow**.
- **From a profile** — long-press a saved profile in the profile selector and choose **Open · Graphical Flow**. Opening the history does not change the active profile.
- **Inside the plugin** — tap **This profile only** above the list to filter by the displayed shot’s profile name. Tap the highlighted profile name to clear the filter. On narrow screens, expand **Shot history** first.
- **Fullscreen** — the plugin opens over Streamline to preserve its fullscreen state. On a standalone page, the top-right expand button toggles browser fullscreen where supported. When Streamline or the browser restricts fullscreen, the button hides or restores the history sidebar instead.
- **Close** — tap **×** at the top right to return to Streamline. A standalone page uses the skin server port reported by Decaid.

Decaid filters history by exact profile name and returns up to 30 shots at a time. Tap **Load older shots** for the next page. The list includes other recipe versions and shots without a profile hash. After a rename, earlier shots remain under the old name. **Apply to Manual** targets the active profile and connected machine shown in the confirmation dialog.

The long-press actions require Streamline's [plugin menu support](https://github.com/decentespresso/streamline-js/blob/main/docs/plugin-surfaces.md#L339-L364). You can also open `/api/v1/plugins/graphical-flow-calibrator.reaplugin/ui` on your Decaid server.

## Calibrate

- **Recorded** is the multiplier stored in the selected shot. **Current** is the last machine reading from AutoCal. The slider and green curve start at **Current**. **Reset** returns to **Current**. The percentage shows the change from **Current** to the selected value. For example, going from 0.835 to 0.722 is a 13.5% decrease. When **Current** is unavailable, the slider, Reset and percentage use **Recorded** instead.
- **Blue interval** highlights a steady part of the shot. Drag either handle, use its arrow keys, or tap a time and adjust in 0.5 s steps. The minimum length is 2.5 s. **Auto range** restores the original interval. If no stable interval was found, tap **Select range** to inspect one manually.
- **Suggested** is a starting point for the highlighted interval. The blue marker shows it on the slider. Changing the interval updates the suggestion and its percentage only. Tap **Preview** to copy it to the slider and update the green curve. Further range edits leave your selection alone. **Reset** keeps the interval.
- Drag the slider or use **−** and **+** for 0.001 steps. The range is 0.350–2.000. The green curve shows recorded machine flow multiplied by the selected value and divided by the recorded value. The dashed curve shows the original when it differs. Orange shows scale flow. Inspect readings by touching the plot, hovering, or using the arrow keys on the focused plot.
- Compare a stable part of the pour after the first drops. The machine estimates volume flow (ml/s) and the scale measures mass flow (g/s). Water density, dissolved coffee and water retained in the puck can keep the curves from matching exactly. Scale latency can also shift the readings in time. The display uses the recorded timestamps without shifting or fitting the data. A preview cannot predict the next extraction.
- With the DE1 idle, tap **Apply to Manual** and review the active profile, machine serial and value. Confirm to switch that profile to Manual. This changes machine calibration and can affect flow-controlled extraction. Keep the machine idle, stay on the same profile and wait for verification. Return to Auto using AutoCal itself.

### Shots without a recorded multiplier

Older imports may omit the multiplier used at brew time. When it is missing or unsupported, **Recorded** shows **×1.000** with a warning icon. This default is an assumption. Tap the icon or the value to enter the original multiplier (0.350–2.000, up to three decimals, point or comma). **Save** stores your entry for that shot in this browser. **Use default** removes it. Neither action changes Decaid history or the machine. The warning stays visible so you can edit the value again.

The chart and **Suggested** use the displayed **Recorded** value. Editing it keeps the selected interval and updates an active preview. The confirmation dialog identifies the default or manually entered value, even if you entered 1.000 yourself. If browser storage is unavailable, the change lasts only while the page is open.

### How the suggestion works

The browser checks the last extraction stage first, then earlier stages if needed. Within one stage it looks for the longest steady interval, preferring the later of equally long matches. It averages each sensor's flow over one-second windows every 0.5 s using the original timestamps. Each window must start at 5 g or more with rising weight, both flows averaging at least 0.3 in their respective units, no measurement gap over 0.5 s, and pressure varying by at most 0.5 bar.

The largest scale-to-machine flow ratio may exceed the smallest by at most 7%. **Suggested** equals **Recorded** times the median ratio, rounded to 0.001. The calculation never uses the slider value as an input.

An explanation replaces the suggestion if readings are missing or appear frozen, integrated scale flow differs from weight gain by more than 10%, or shifting the scale readings by 0.5 s changes the estimate by more than 5%. The shift check needs three paired windows within the same stage and never changes the displayed curve. Estimates outside 0.350–2.000 are withheld. You can still compare the curves and adjust the slider by hand. Only the confirmed **Apply to Manual** action sends the selected value to AutoCal.

## Compatibility and recovery

Preview needs usable recorded machine flow and weight flow. Applying requires a ready AutoCal with a valid active profile and connected machine. If the original machine or profile version differs or cannot be verified, the confirmation dialog warns you. Check the active profile, machine model, serial and proposed change before confirming. The plugin checks this target again immediately before sending the request and when verifying the result.

The graphical plugin only serves UI and menu data. The browser reads Decaid shot history and AutoCal's view, rechecks the reviewed context and sends a single confirmed Manual request to AutoCal's mode endpoint. It never writes to the machine or edits shot history directly. AutoCal's own checks still apply.

- **Preview only** — verify the active profile and connected DE1, then tap refresh. Check AutoCal if its controls are unavailable.
- **Cannot verify Streamline** — the overlay checks the active skin port before loading shots. Check the Decaid connection and tap refresh to retry, or close the overlay and reopen it from Streamline.
- **Pending or unconfirmed** — check AutoCal's panel and the actual multiplier before brewing or attempting another change. A timeout does not cancel a queued command. No write is automatically retried.
- **Verified** — AutoCal returned Manual for the correct profile and machine with both the saved and live values matching the selection.

Tested on a physical DE1. The current integration targets [AutoCal's own UI contract](https://github.com/tadelv/decaid-de1-autocal-plugin/blob/v2.1.1/src/ui.js#L474-L504). Future versions may change it.

## Try it offline

After building, open `dist/demo.html` in a browser. The demo uses synthetic shots and a simulated AutoCal. It needs no server, cannot reach your machine and resets simulated AutoCal on reload. On the first shot, select 17–23 s and tap **Preview** to try the suggested 0.722. This number is specific to the demo. Select the fifth shot to try editing a missing multiplier and reviewing the warnings.

## Build and test

Use Node.js 22 or later and the `zip` command. The build and core tests have no npm dependencies.

```sh
npm run build
npm test
```

The build produces the installable ZIP, the unpacked `.reaplugin` directory and the offline demo in `dist/`. Edit the source in `src/`, then rebuild.

Two optional integration tests use trusted local copies of the upstream scripts. The host, storage events and machine are simulated in memory. Supply both paths to run all tests.

```sh
AUTOCAL_JS=/path/to/auto-flow-cal.reaplugin/plugin.js \
STREAMLINE_SURFACES_JS=/path/to/streamline-js/src/modules/plugin-surfaces.js \
npm test
```

For the optional browser smoke test, make the Playwright package and Chrome available, then run `node test/browser.cjs` after building. Screenshots go to `output/playwright/`.

## Credits

Decaid plugin by Oleg Philippov. Thanks to Damian Brakel (Damian-AU) for the original [Graphical Flow Calibrator](https://github.com/Damian-AU/Graphical_Flow_Calibrator), which inspired this plugin.

## License

This Decaid plugin is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). The installable ZIP includes the full license text in `plugin.js`.

## References

- [Decaid plugin guide](https://github.com/decentespresso/decaid/blob/main/doc/Plugins.md)
- [Decaid shot history API](https://github.com/decentespresso/decaid/blob/main/doc/Skins.md#L1291-L1413)
