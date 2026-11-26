# Phase 1 manual checklist: project and tools

These are setup checks, not tests of a working shop application. Open Windows PowerShell before starting.

1. **Do:** Run `node --version`.
   **Expect:** A version such as `v24.18.0`.
   **If it fails:** Node.js may not be installed or its PATH entry may be missing. Reopen PowerShell after installation and try again.

2. **Do:** Run `npm.cmd --version`.
   **Expect:** A version such as `11.16.0`.
   **If it fails:** npm normally comes with Node.js. Repair or reinstall Node.js, then reopen PowerShell.

3. **Do:** Run `git --version`.
   **Expect:** A version such as `git version 2.56.1.windows.1`.
   **If it fails:** Install Git for Windows or reopen PowerShell after installing it.

4. **Do:** On your Android phone, look for and open the Expo Go app.
   **Expect:** Expo Go opens. The phone app itself is not built yet.
   **If it fails:** Install Expo Go from the Android app store before Phase 3.

5. **Do:** Open the [computer order preview](../designs/computer-order-mockup.html) or the [mobile stock preview](../designs/mobile-stock-mockup.html) in a browser.
   **Expect:** A light-and-gold example screen with a design-preview notice.
   **If it fails:** Check that the project files exist, then open the HTML file from File Explorer. These previews do not save anything.

6. **Break it on purpose. Do:** From the project folder, run `Test-Path '.\this-file-does-not-exist.txt'`.
   **Expect:** `False`; this demonstrates how to recognise a missing file.
   **If it fails:** If it says `True`, a file with that name exists. Do not delete it; use another nonexistent filename for this check.

**Phase works if:** the required tools (Node.js, npm and Git) are installed and checked, the project previews open, the documentation is reviewed, and you confirm the phase. The database and application are not yet ready for shop data.
