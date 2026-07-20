# Pilot page HUD

> **Historical document.** This is the original design brief, written before the pilot page was implemented. Everything it describes as future work now exists: the ESP32-CAM onboard feed (documentation/video/esp32_cam_design.md), the controls customization page (documentation/pilot_HUD/pilot_controls.md), keyboard and game controller input, and the camera switcher. It is kept as a record of the initial intent; for how the page actually works, follow those documents and documentation/ws-communication/protocol.md.

This document describes the initial plan for the pilot page.

## Feed

The live video feed shows the mediamtx-converted rtsp stream from the 4 pool cameras. We don't worry about the esp32Cam video stream yet, that's an implementation for the far future.

Need to be able to switch the live feed between the available feeds (currently 4 pool cameras plus optionally the esp32cam). 

Architecture needs to allow for future changes, like split view (2 video feeds at once), or other possible future features.


## Control

This is its own section below the live feed. 
Needs a lot of planning. The main idea is to have some default controls (as seen on the HUD_diagram.png), but are able to be freely edited and customized.
Example possible customizations (TO BE DECIDED): change input system (up/down buttons -> lever), change what message they send to the websocket (up button: sends "up" -> sends "climb" or "subir" or "jump" or whatever the user wants)

The customization page is very well in the future, but we should be mindful in the first development to allow for changes to be made easily.

The page should also work for keyboard and game controllers. I have no idea how to do this.


## Map

Currently just a still placeholder image.
Future intention: show top-view of pool (still image), and point to the location of live cameras.
Not to be implemented yet.

## General flow

User gets here from their /my-rovs page, or in the future the team's rovs. If the rov is not owned by them, they can't access the page.



Disconnect button (top-right): Safely stops the ROV and disconnects, redirecting the user to the page they came from.
